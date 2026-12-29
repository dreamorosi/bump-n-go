# bump-n-go

An opinionated changelog generator and versioning tool for both monorepos and single-package repositories. Automatically generates changelogs based on conventional commits, determines semantic version bumps, and updates package versions consistently.

## Features

- 🚀 **Automatic Changelog Generation** - Generate changelogs from conventional commits
- 📦 **Universal Repository Support** - Works with both monorepos (npm workspaces) and single-package repositories
- 🔢 **Semantic Versioning** - Automatically determine version bumps (major/minor/patch)
- 🏷️ **Prerelease Support** - Preserve prerelease identifiers (alpha, beta, rc)
- 🔒 **Private Package Handling** - Exclude private packages from main changelog
- 🔗 **Dependency Updates** - Update intra-project dependencies automatically
- 📝 **Individual Changelogs** - Generate workspace-specific changelog files
- 🔧 **Package Version Bumping** - Update all package.json files consistently
- 🏁 **No Tags Required** - Works from first commit when no git tags exist
- 🤖 **GitHub Actions Integration** - Sets output variable with new version in GitHub workflows

## Installation

```bash
npm install -g bump-n-go
```

## Usage

### Basic Usage

```bash
npx bump-n-go
```

### Options

```bash
# Dry run (preview changes without writing)
npx bump-n-go --dry-run

# Force a specific version bump type
npx bump-n-go --type minor

# Enable verbose logging
npx bump-n-go --verbose
```

### GitHub Actions Integration

When running in GitHub Actions workflows, the tool automatically sets an output variable with the new version:

```yaml
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          
      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 'latest'
          
      - name: Bump version
        id: bump
        run: npx bump-n-go
        
      # Access the new version in subsequent steps
      - name: Create Release
        run: echo "Creating release for version ${{ steps.bump.outputs.new_version }}"
```

### Example Output

When running with `--dry-run --verbose`, you'll see output like:

```sh
Last tag: v1.2.0
Found 5 commits
Found 3 workspaces
Determined version bump type: minor
New version: 1.3.0
Dry run enabled, no changes will be made
```

For repositories without tags:

```sh
Last tag: null
Found 3 commits
Found 1 workspaces
Determined version bump type: minor
Using package.json version as baseline: 0.0.1
New version: 0.1.0
Dry run enabled, no changes will be made
```

## How It Works

1. **Analyzes Git History** - Scans commits since the last git tag (or from first commit if no tags exist)
2. **Parses Conventional Commits** - Extracts commit types and scopes
3. **Maps to Workspaces** - Associates commits with affected packages (or root package for single-package repos)
4. **Filters Relevant Changes** - Excludes dev dependencies and internal tooling changes
5. **Determines Version Bump** - Calculates semantic version increase
6. **Generates Changelogs** - Updates root and workspace-specific CHANGELOG.md files
7. **Bumps Versions** - Updates all package.json files and dependencies

## Conventional Commits

The tool recognizes these conventional commit types:

| Type                     | Version Bump | Changelog Section        |
| ------------------------ | ------------ | ------------------------ |
| `feat` / `feature`       | minor        | Features                 |
| `improv`                 | minor        | Improvements             |
| `fix`                    | patch        | Bug Fixes                |
| `refactor`               | patch        | Improvements             |
| `perf`                   | patch        | Improvements             |
| `chore`                  | patch        | Maintenance              |
| `build`                  | patch        | Build System             |
| `BREAKING CHANGE` or `!` | major        | Commit's type section    |

**Note:** `ci`, `test`, `docs`, and `style` commits are excluded from version bumps and changelogs as they represent work that doesn't affect end-user functionality. Breaking changes also accept the `BREAKING-CHANGE` and `BREAKING CHANGES` footers and are listed under their commit type section while triggering a major bump.

### Commit Format

```sh
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

#### Examples

```bash
feat(auth): add OAuth2 support
fix(api): resolve memory leak in webhook handler
feat!: remove deprecated methods
```

## Repository Configuration

### Monorepos

Configure workspaces in your root `package.json`:

```json
{
  "workspaces": [
    "packages/*",
    "apps/*"
  ]
}
```

Or with object format:

```json
{
  "workspaces": {
    "packages": [
      "packages/*",
      "apps/*"
    ]
  }
}
```

pnpm reads its workspaces from `pnpm-workspace.yaml`. Add the same globs to `workspaces` in the root `package.json` too, so bump-n-go can find them; pnpm ignores the field.

In a monorepo, a commit belongs to the workspace its scope names. The scope can be the package name without its npm scope (`tool-plugin` for `@scope/tool-plugin`), the full package name (`@scope/tool-plugin`), or the workspace's directory name (`plugin` for `packages/plugin`). Commits without a scope, or with a scope that matches no workspace, don't appear in changelogs.

### Single-Package Repositories

For single-package repositories, no special configuration is needed. The tool will automatically treat the root package as the sole workspace and process all commits accordingly.

```json
{
  "name": "my-package",
  "version": "1.0.0",
  "description": "A single package repository"
}
```

## Version Management

### No Tags Required

The tool works seamlessly even when no git tags exist in your repository:

- **First Run**: Uses the current `package.json` version as the baseline
- **Version Calculation**: Analyzes all commits from the beginning of the repository
- **Automatic Baseline**: No manual setup required for new repositories

### Prerelease Support

The tool automatically detects and preserves prerelease identifiers:

- `2.2.2-alpha` + patch → `2.2.3-alpha`
- `2.2.2-alpha` + minor → `2.3.0-alpha`
- `2.2.2-alpha` + major → `3.0.0-alpha`

### Dependency Updates

Intra-project dependencies are updated while preserving version range operators:

- `^1.0.0` → `^2.1.0`
- `~1.0.0` → `~2.1.0`
- `>=1.0.0` → `>=2.1.0`
- `file:../path`, `workspace:*`, `catalog:`, `link:`, `portal:`, `npm:` and other protocol specifiers → unchanged (the package manager resolves them)

A package without a `version` field gets one right after `name`.

### Private Packages

- **Main Changelog**: Private packages are excluded from the root `CHANGELOG.md`
- **Individual Changelogs**: All packages get their workspace-specific `CHANGELOG.md` updated
- **Version Bumping**: Private packages receive version updates like public packages

### Changelog Filtering

The tool automatically excludes certain types of changes from changelogs:

- **Development Dependencies**: Changes to `devDependencies` don't appear in changelogs
- **CI, Docs, Style, and Test Commits**: Filtered out of version bumps and changelogs
- **Private Package Changes**: Private packages don't contribute to the main changelog

### Root CHANGELOG.md

```markdown
# Changelog

## [2.1.0](https://github.com/user/repo/compare/v2.0.0...v2.1.0) (2024-01-15)

### Features

- **api** add new authentication endpoint ([abc1234](https://github.com/user/repo/commit/abc1234))
- **ui** implement dark mode toggle ([def5678](https://github.com/user/repo/commit/def5678))

### Bug Fixes

- **core** fix memory leak in event handlers ([ghi9012](https://github.com/user/repo/commit/ghi9012))
```

### Workspace CHANGELOG.md

```markdown
# Changelog

## [2.1.0](https://github.com/user/repo/compare/v2.0.0...v2.1.0) (2024-01-15)

### Features

- add new authentication endpoint ([abc1234](https://github.com/user/repo/commit/abc1234))

### Bug Fixes

- fix memory leak in event handlers ([ghi9012](https://github.com/user/repo/commit/ghi9012))
```

## Requirements

- Node.js 23+ (uses experimental glob feature)
- Git repository with conventional commits
- npm workspaces setup (for monorepos only)

## License

Apache-2.0

## Contributing

Contributions are welcome! Please read our contributing guidelines and submit pull requests to our repository.

## Related

- [Conventional Commits](https://www.conventionalcommits.org/)
- [Semantic Versioning](https://semver.org/)
- [npm workspaces](https://docs.npmjs.com/cli/v7/using-npm/workspaces)
- [Node.js Glob API](https://nodejs.org/api/fs.html#fsglobsyncpattern-options)
