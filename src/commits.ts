import { relative } from 'node:path';
import { CommitParser } from 'conventional-commits-parser';
import { ChangeTypeMapping } from './constants.js';
import { getChangedFiles, getFileDiff } from './git.js';
import type { ParsedCommit, RawCommit, Workspace } from './types.js';

/**
 * Footer keywords that mark a commit as a breaking change.
 */
const breakingChangeKeywords = [
	'BREAKING CHANGE',
	'BREAKING-CHANGE',
	'BREAKING CHANGES',
];

/**
 * Parser instance for conventional commits.
 *
 * Configured to parse commit messages according to conventional commit format
 * with support for breaking changes and scoped commits.
 */
const parser = new CommitParser({
	headerPattern: /^(\w*)(?:\(([^)]*)\))?: (.*)$/,
	headerCorrespondence: ['type', 'scope', 'subject'],
	breakingHeaderPattern: /^(\w*)(?:\(([^)]*)\))?!: (.*)$/,
	noteKeywords: breakingChangeKeywords,
});

/**
 * Checks if a commit type is valid according to the change type mapping.
 *
 * @param type - the commit type to validate
 * @returns true if the type is allowed, false otherwise
 */
const isAllowedType = (type: string): type is keyof typeof ChangeTypeMapping =>
	Object.keys(ChangeTypeMapping).includes(type);

/**
 * Determines if a commit is a Dependabot group commit.
 *
 * Group commits are special dependency update commits that affect multiple
 * packages at once and need special handling for workspace detection.
 *
 * @param subject - the commit subject line
 * @param scope - the commit scope
 * @returns true if this is a Dependabot group commit
 */
const isDependabotGroupCommit = (subject: string, scope: string): boolean =>
	scope === 'deps' && /bump the .+ group/.test(subject);

/**
 * Determines if a commit is a version bump commit that should be excluded from changelogs.
 *
 * Version bump commits are typically generated as part of the release process
 * and should not trigger additional version bumps or appear in changelogs.
 *
 * @param type - the commit type
 * @param subject - the commit subject line
 * @returns true if this is a version bump commit that should be excluded
 */
const isVersionBumpCommit = (type: string, subject: string): boolean =>
	type === 'chore' && subject.trim().startsWith('bump version');

/**
 * Analyzes a git diff to determine if production dependencies were changed.
 *
 * Parses the diff output to check if changes occurred within the "dependencies"
 * section of a package.json file, excluding devDependencies and other sections.
 *
 * @param diff - the git diff output to analyze
 * @returns true if production dependencies were modified
 */
const hasProductionDependencyChanges = (diff: string): boolean => {
	// Look for changes in the "dependencies" section (not devDependencies)
	// Git diff format: lines starting with + or - show additions/removals
	// We need to check if any lines with + or - are within the "dependencies" section

	const lines = diff.split('\n');
	let inDependenciesSection = false;

	for (const line of lines) {
		// Check for section boundaries
		if (line.includes('"dependencies"') && line.includes(':')) {
			inDependenciesSection = true;
		} else if (line.includes('"devDependencies"') && line.includes(':')) {
			inDependenciesSection = false;
		} else if (
			line.includes('"peerDependencies"') ||
			line.includes('"optionalDependencies"') ||
			line.includes('"scripts"') ||
			line.includes('"engines"') ||
			line.includes('"repository"') ||
			line.includes('"keywords"') ||
			line.includes('"author"') ||
			line.includes('"license"') ||
			line.includes('"bugs"') ||
			line.includes('"homepage"') ||
			line.includes('"main"') ||
			line.includes('"module"') ||
			line.includes('"types"') ||
			line.includes('"bin"') ||
			line.includes('"files"') ||
			line.includes('"workspaces"') ||
			line.includes('"private"') ||
			line.includes('"name"') ||
			line.includes('"version"') ||
			line.includes('"description"')
		) {
			// Reset when we hit other top-level sections
			inDependenciesSection = false;
		}

		// If we're in the dependencies section and see a change (+ or -)
		if (
			inDependenciesSection &&
			(line.startsWith('+') || line.startsWith('-'))
		) {
			// Ignore the section header line itself
			if (!line.includes('"dependencies"')) {
				return true;
			}
		}
	}

	return false;
};

/**
 * Identifies workspaces affected by changes to package.json files.
 *
 * Analyzes changed files from a commit to determine which workspaces
 * had their production dependencies modified. Used primarily for
 * Dependabot group commits that affect multiple packages.
 *
 * @param changedFiles - array of file paths that were changed in the commit
 * @param workspaces - record of all workspaces in the monorepo
 * @param rootPath - the root path of the monorepo
 * @param commitHash - the commit hash for getting file diffs
 * @returns array of workspaces that had production dependency changes
 */
const getAffectedWorkspacesFromChangedFiles = (
	changedFiles: string[],
	workspaces: Record<string, Workspace>,
	rootPath: string,
	commitHash: string
): Workspace[] => {
	const affectedWorkspaces: Workspace[] = [];

	// Filter for package.json files only
	const packageJsonFiles = changedFiles.filter((file) =>
		file.endsWith('package.json')
	);

	for (const file of packageJsonFiles) {
		// Skip root package.json
		if (file === 'package.json') continue;

		// Find workspace that matches this file path
		for (const workspace of Object.values(workspaces)) {
			// Convert absolute workspace path to relative path from root
			const workspaceRelativePath = relative(rootPath, workspace.path);
			if (file.startsWith(`${workspaceRelativePath}/`)) {
				// Skip private workspaces to avoid unnecessary diff operations
				if (workspace.isPrivate) {
					break;
				}

				// Get the diff for this specific package.json file
				const diff = getFileDiff(rootPath, commitHash, file);

				// Only include workspace if production dependencies were changed
				if (hasProductionDependencyChanges(diff)) {
					affectedWorkspaces.push(workspace);
				}
				break;
			}
		}
	}

	return affectedWorkspaces;
};

/**
 * Finds the workspace a commit scope refers to.
 *
 * A scope matches a workspace by its short name (the package name without
 * its npm scope), its full package name, or the name of its directory. The
 * directory match lets a package published as `@scope/tool-plugin` from
 * `packages/plugin` be referred to as `feat(plugin): ...`. A short name match
 * always wins.
 *
 * @param scope - the commit scope
 * @param workspaces - record of all workspaces keyed by short name
 * @returns the matching workspace, if any
 *
 * @example
 * ```typescript
 * findWorkspaceForScope('plugin', workspaces);
 * // Returns the workspace at packages/plugin, named @scope/tool-plugin
 * ```
 */
const findWorkspaceForScope = (
	scope: string,
	workspaces: Record<string, Workspace>
): Workspace | undefined =>
	workspaces[scope] ??
	Object.values(workspaces).find(
		(workspace) =>
			workspace.name === scope ||
			workspace.path.split(/[\\/]/).filter(Boolean).pop() === scope
	);

/**
 * Escapes a string so it can be used literally inside a RegExp.
 */
const escapeRegExp = (value: string): string =>
	value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Checks whether a commit subject mentions a dependency name as a standalone
 * package name rather than as a substring of another package name.
 *
 * @param subject - the commit subject
 * @param depName - the dependency package name to look for
 * @returns true when the dependency is mentioned as a whole package name
 */
const matchesDependencyName = (subject: string, depName: string): boolean => {
	const pattern = new RegExp(
		`(?<![a-zA-Z0-9@._/-])${escapeRegExp(depName)}(?![a-zA-Z0-9@._/-])`
	);
	return pattern.test(subject);
};

/**
 * Adds a commit to a workspace and marks it as changed.
 */
const addCommitToWorkspace = (
	workspace: Workspace,
	commit: ParsedCommit
): void => {
	workspace.changed = true;
	workspace.commits.push(commit);
};

/**
 * Parses raw commits and associates them with affected workspaces.
 *
 * Processes conventional commits to extract metadata and determine which
 * workspaces are affected by each commit. Handles both direct workspace
 * commits (scoped to a specific package) and dependency updates. For
 * single-package repos (where root package is the only workspace), assigns
 * all valid commits to the root workspace.
 *
 * @param commits - array of raw commit data from git
 * @param workspaces - record of all workspaces in the monorepo
 * @param rootPath - the root path of the monorepo
 * @returns object containing updated workspaces and change detection flag
 *
 * @example
 * ```typescript
 * const { workspaces, workspaceChanged } = parseCommits(
 *   rawCommits,
 *   workspaceData,
 *   '/path/to/repo'
 * );
 * ```
 */
const parseCommits = (
	commits: RawCommit[],
	workspaces: Record<string, Workspace>,
	rootPath: string
): {
	workspaces: Record<string, Workspace>;
	workspaceChanged: boolean;
} => {
	let workspaceChanged = false;

	// Check if this is a single-package repo (root package is the only workspace)
	const workspaceEntries = Object.values(workspaces);
	const isSinglePackageRepo =
		workspaceEntries.length === 1 && workspaceEntries[0]?.path === rootPath;
	const rootWorkspace = isSinglePackageRepo ? workspaceEntries[0] : null;

	for (const commit of commits) {
		const r = parser.parse(`${commit.subject}\n\n${commit.body}`);
		const { subject, type, scope, notes } = r;

		if (!subject || !type || !isAllowedType(type)) {
			continue;
		}

		// Skip types that don't affect end-user functionality
		if (['ci', 'style', 'docs', 'test'].includes(type)) {
			continue;
		}

		// Skip version bump commits as they should not trigger additional version bumps
		if (isVersionBumpCommit(type, subject)) {
			continue;
		}

		const breaking = notes.some((note) =>
			breakingChangeKeywords.includes(note.title)
		);

		// For single-package repos, assign all valid commits to the root workspace
		if (isSinglePackageRepo && rootWorkspace) {
			addCommitToWorkspace(rootWorkspace, {
				subject,
				type,
				scope: scope || rootWorkspace.shortName,
				notes,
				breaking,
				hash: commit.hash,
			});
			workspaceChanged = true;
			continue;
		}

		// For multi-package repos, require scope to match workspace
		if (!scope) {
			continue;
		}

		// Find matching package for scoped commits
		const pkg = findWorkspaceForScope(scope, workspaces);
		if (pkg) {
			addCommitToWorkspace(pkg, {
				subject,
				type,
				scope,
				notes,
				breaking,
				hash: commit.hash,
			});

			workspaceChanged = true;
		}

		// Handle dependency updates
		if (scope === 'deps') {
			if (isDependabotGroupCommit(subject, scope) && commit.hash) {
				// Handle group commits using git diff analysis
				const changedFiles = getChangedFiles(rootPath, commit.hash);
				const affectedWorkspaces = getAffectedWorkspacesFromChangedFiles(
					changedFiles,
					workspaces,
					rootPath,
					commit.hash
				);

				for (const workspace of affectedWorkspaces) {
					addCommitToWorkspace(workspace, {
						subject,
						type,
						scope,
						notes,
						breaking,
						hash: commit.hash,
					});
					workspaceChanged = true;
				}
			} else {
				// Prefer the actual changed files when git data is available
				const changedFiles = commit.hash
					? getChangedFiles(rootPath, commit.hash)
					: [];
				const affectedWorkspaces =
					changedFiles.length > 0
						? getAffectedWorkspacesFromChangedFiles(
								changedFiles,
								workspaces,
								rootPath,
								commit.hash as string
							)
						: Object.values(workspaces).filter(
								(workspace) =>
									!workspace.isPrivate &&
									workspace.dependencyNames.some((depName) =>
										matchesDependencyName(subject, depName)
									)
							);

				for (const workspace of affectedWorkspaces) {
					addCommitToWorkspace(workspace, {
						subject,
						type,
						scope,
						notes,
						breaking,
						hash: commit.hash,
					});
					workspaceChanged = true;
				}
			}
		}
	}

	return { workspaces, workspaceChanged };
};

export {
	parseCommits,
	findWorkspaceForScope,
	isAllowedType,
	isDependabotGroupCommit,
	hasProductionDependencyChanges,
	getAffectedWorkspacesFromChangedFiles,
	isVersionBumpCommit,
};
