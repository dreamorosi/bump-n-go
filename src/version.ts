import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Workspace } from './types.js';

/**
 * Detects the indentation style and trailing newline from original file content.
 *
 * Analyzes the original JSON file content to determine whether it uses tabs
 * or spaces for indentation, how many spaces if using spaces, and whether
 * there's a trailing newline.
 *
 * @param originalContent - the original file content as a string
 * @returns object containing indent string and whether to add trailing newline
 */
const detectFormatting = (
	originalContent: string
): { indent: string; hasTrailingNewline: boolean } => {
	// Check for trailing newline
	const hasTrailingNewline = originalContent.endsWith('\n');

	// Look for the first indented line to detect indentation style
	const lines = originalContent.split('\n');
	for (const line of lines) {
		if (line.startsWith('\t') || line.startsWith(' ')) {
			// Found an indented line, use its leading whitespace as the indent
			const indent = line.slice(0, line.length - line.trimStart().length);
			return { indent, hasTrailingNewline };
		}
	}

	// Default to tabs with trailing newline if no indentation detected (fallback for unformatted JSON)
	return { indent: '\t', hasTrailingNewline: true };
};

/**
 * Preserves version range operators when updating dependency versions.
 *
 * Extracts and maintains the semantic version range operator (^, ~, >=, etc.)
 * from the current version range and applies it to the new version.
 *
 * @param currentRange - the current version range (e.g., "^1.0.0", "~2.1.0")
 * @param newVersion - the new version to apply the range to
 * @returns the new version with the preserved range operator
 *
 * @example
 * ```typescript
 * preserveVersionRange("^1.0.0", "2.1.0") // Returns "^2.1.0"
 * preserveVersionRange("~1.5.0", "2.1.0") // Returns "~2.1.0"
 * preserveVersionRange(">=1.0.0", "2.1.0") // Returns ">=2.1.0"
 * ```
 */
const preserveVersionRange = (
	currentRange: string,
	newVersion: string
): string => {
	// Extract the operator prefix (^, ~, >=, etc.) and preserve it
	const operatorMatch = currentRange.match(/^(\^|~|>=|>|<=|<|=)?(.+)$/);
	if (!operatorMatch) return newVersion;

	const [, operator = ''] = operatorMatch;
	return `${operator}${newVersion}`;
};

/**
 * Checks whether a dependency specifier uses a protocol rather than a
 * version range, such as `workspace:*`, `catalog:`, `file:../x`, `link:`,
 * `portal:`, `npm:other@1` or a git URL. Version ranges never contain a
 * protocol, so these are left for the package manager to resolve.
 *
 * @param specifier - the dependency specifier from package.json
 * @returns true when the specifier starts with a protocol
 *
 * @example
 * ```typescript
 * isProtocolSpecifier('workspace:*'); // true
 * isProtocolSpecifier('^1.2.0'); // false
 * ```
 */
const isProtocolSpecifier = (specifier: string): boolean =>
	/^[a-z][a-z0-9+.-]*:/i.test(specifier);

/**
 * Returns a copy of a package.json object with a `version` field placed
 * right after `name`, where npm puts it, instead of at the end.
 *
 * @param pkg - the parsed package.json
 * @returns the same fields, with `version` after `name`
 */
const withVersionAfterName = (
	pkg: Record<string, unknown>
): Record<string, unknown> => {
	if (!('name' in pkg)) return { version: undefined, ...pkg };
	const ordered: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(pkg)) {
		ordered[key] = value;
		if (key === 'name') ordered.version = undefined;
	}
	return ordered;
};

const dependencyTypes = [
	'dependencies',
	'devDependencies',
	'peerDependencies',
] as const;

/**
 * Updates intra-workspace dependency ranges in a dependency-bearing object.
 *
 * @param target - object containing dependency sections (package.json or lock entry)
 * @param workspaceNames - names of all workspaces in the repository
 * @param newVersion - the new version to apply
 */
const updateIntraWorkspaceDependencies = (
	target: Record<string, unknown>,
	workspaceNames: Set<string>,
	newVersion: string
): void => {
	for (const depType of dependencyTypes) {
		const deps = target[depType];
		if (!deps || typeof deps !== 'object') continue;

		const dependencyMap = deps as Record<string, unknown>;
		for (const [depName, currentRange] of Object.entries(dependencyMap)) {
			// Skip protocol specifiers (workspace:, catalog:, file:, link:, npm:, ...).
			// They aren't version ranges, and the package manager resolves them.
			if (
				workspaceNames.has(depName) &&
				typeof currentRange === 'string' &&
				!isProtocolSpecifier(currentRange)
			) {
				dependencyMap[depName] = preserveVersionRange(currentRange, newVersion);
			}
		}
	}
};

/**
 * Updates a workspace's package.json file with new version and dependency versions.
 *
 * Updates the package version and any intra-project dependencies to maintain
 * consistency across the repository. Preserves version range operators and
 * skips local file references. Works for both monorepo workspaces and
 * single-package repositories.
 *
 * @param workspace - the workspace to update
 * @param newVersion - the new version to set
 * @param allWorkspaces - record of all workspaces for dependency resolution
 */
const updateWorkspacePackageJson = (
	workspace: Workspace,
	newVersion: string,
	allWorkspaces: Record<string, Workspace>
): void => {
	const pkgPath = join(workspace.path, 'package.json');
	if (!existsSync(pkgPath)) return;

	const originalContent = readFileSync(pkgPath, 'utf-8');
	const pkg = JSON.parse(originalContent);

	// Detect original formatting
	const { indent, hasTrailingNewline } = detectFormatting(originalContent);

	// Update the package version, adding it after the name if it was missing
	const versioned = 'version' in pkg ? pkg : withVersionAfterName(pkg);
	versioned.version = newVersion;

	// Update intra-project dependencies
	const workspaceNames = new Set(
		Object.values(allWorkspaces).map((ws) => ws.name)
	);
	updateIntraWorkspaceDependencies(versioned, workspaceNames, newVersion);

	// Write back with preserved formatting
	const jsonContent = JSON.stringify(versioned, null, indent);
	const finalContent = hasTrailingNewline ? `${jsonContent}\n` : jsonContent;
	writeFileSync(pkgPath, finalContent, 'utf-8');
};

/**
 * Updates the package-lock.json file with new workspace versions.
 *
 * Scans the lockfile for workspace packages and updates their version
 * references and intra-workspace dependency ranges to maintain consistency
 * with the new version. Entries are matched by path because npm omits `name`
 * when it equals the workspace's directory name.
 *
 * @param rootPath - the root path of the monorepo
 * @param newVersion - the new version to set
 * @param allWorkspaces - record of all workspaces to match against the lockfile
 */
const updatePackageLock = (
	rootPath: string,
	newVersion: string,
	allWorkspaces: Record<string, Workspace>
): void => {
	const lockPath = join(rootPath, 'package-lock.json');
	if (!existsSync(lockPath)) return;

	const lockfile = JSON.parse(readFileSync(lockPath, 'utf-8'));
	let updated = false;

	// Create a set of workspace names for faster lookup
	const workspaceNames = new Set(
		Object.values(allWorkspaces).map((ws) => ws.name)
	);
	// Lockfile keys are relative to the root and always use forward slashes
	const workspacePaths = new Set(
		Object.values(allWorkspaces).map((ws) =>
			relative(rootPath, ws.path).replaceAll('\\', '/')
		)
	);
	const hasRootWorkspace = Object.values(allWorkspaces).some(
		(ws) => ws.path === rootPath
	);

	if (hasRootWorkspace) {
		lockfile.version = newVersion;
		updated = true;
	}

	// Update package references in the lockfile
	if (lockfile.packages) {
		for (const [pkgPath, pkgInfo] of Object.entries(lockfile.packages)) {
			if (typeof pkgInfo !== 'object' || !pkgInfo) continue;

			const lockEntry = pkgInfo as Record<string, unknown>;

			if (pkgPath === '') {
				if (hasRootWorkspace) {
					lockEntry.version = newVersion;
					updateIntraWorkspaceDependencies(
						lockEntry,
						workspaceNames,
						newVersion
					);
					updated = true;
				}
				continue;
			}

			if (workspacePaths.has(pkgPath)) {
				lockEntry.version = newVersion;
				updateIntraWorkspaceDependencies(lockEntry, workspaceNames, newVersion);
				updated = true;
			}
		}
	}

	// Update legacy npm v1 lockfile dependency entries
	if (lockfile.dependencies) {
		for (const [depName, depInfo] of Object.entries(lockfile.dependencies)) {
			if (
				depInfo &&
				typeof depInfo === 'object' &&
				workspaceNames.has(depName)
			) {
				(depInfo as { version: string }).version = newVersion;
				updated = true;
			}
		}
	}

	// Only write if we made updates
	if (updated) {
		writeFileSync(lockPath, `${JSON.stringify(lockfile, null, 2)}\n`, 'utf-8');
	}
};

/**
 * Bumps versions across all workspace packages and updates the lockfile.
 *
 * Orchestrates the version update process by updating all workspace
 * package.json files and the root package-lock.json file to maintain
 * consistency across the repository. Works for both monorepos and
 * single-package repositories.
 *
 * @param rootPath - the root path of the repository
 * @param workspaces - record of all workspaces to update
 * @param newVersion - the new version to set across all packages
 *
 * @example
 * ```typescript
 * bumpVersions('/path/to/repo', workspaces, '2.1.0');
 * ```
 */
const bumpVersions = (
	rootPath: string,
	workspaces: Record<string, Workspace>,
	newVersion: string
): void => {
	// Update all workspace package.json files
	for (const workspace of Object.values(workspaces)) {
		updateWorkspacePackageJson(workspace, newVersion, workspaces);
	}

	// Update package-lock.json
	updatePackageLock(rootPath, newVersion, workspaces);
};

export {
	bumpVersions,
	detectFormatting,
	isProtocolSpecifier,
	preserveVersionRange,
	updatePackageLock,
	updateWorkspacePackageJson,
	withVersionAfterName,
};
