import { beforeEach, expect, it, vi } from 'vitest';
import { getFileDiff } from '../../src/git.js';

const mocks = vi.hoisted(() => ({
	execFileSync: vi.fn(),
}));

vi.mock('node:child_process', () => ({
	execFileSync: mocks.execFileSync,
}));

beforeEach(() => {
	vi.clearAllMocks();
});

it('returns file diff content', () => {
	// Prepare
	const mockDiff = 'diff --git a/file.ts b/file.ts\n+added line\n-removed line';
	mocks.execFileSync.mockReturnValue(Buffer.from(mockDiff));

	// Act
	const result = getFileDiff('/test/path', 'abc123', 'src/file.ts');

	// Assess
	expect(mocks.execFileSync).toHaveBeenCalledWith(
		'git',
		['show', 'abc123', '--', 'src/file.ts'],
		{
			cwd: '/test/path',
		}
	);
	expect(result).toBe(mockDiff);
});

it('returns empty string when getFileDiff command fails', () => {
	// Prepare
	mocks.execFileSync.mockImplementation(() => {
		throw new Error('Git command failed');
	});

	// Act
	const result = getFileDiff('/test/path', 'abc123', 'src/file.ts');

	// Assess
	expect(result).toBe('');
});

it('properly passes file paths with spaces', () => {
	// Prepare
	const mockDiff = 'diff content';
	mocks.execFileSync.mockReturnValue(Buffer.from(mockDiff));

	// Act
	const result = getFileDiff('/test/path', 'abc123', 'src/file with spaces.ts');

	// Assess
	expect(mocks.execFileSync).toHaveBeenCalledWith(
		'git',
		['show', 'abc123', '--', 'src/file with spaces.ts'],
		{
			cwd: '/test/path',
		}
	);
	expect(result).toBe(mockDiff);
});

it('handles empty diff output', () => {
	// Prepare
	mocks.execFileSync.mockReturnValue(Buffer.from(''));

	// Act
	const result = getFileDiff('/test/path', 'abc123', 'src/file.ts');

	// Assess
	expect(result).toBe('');
});

it('handles non-Error exceptions', () => {
	// Prepare
	mocks.execFileSync.mockImplementation(() => {
		throw 'String error';
	});

	// Act
	const result = getFileDiff('/test/path', 'abc123', 'src/file.ts');

	// Assess
	expect(result).toBe('');
});
