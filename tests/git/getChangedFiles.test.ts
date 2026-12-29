import { beforeEach, expect, it, vi } from 'vitest';
import { getChangedFiles } from '../../src/git.js';

const mocks = vi.hoisted(() => ({
	execFileSync: vi.fn(),
}));

vi.mock('node:child_process', () => ({
	execFileSync: mocks.execFileSync,
}));

beforeEach(() => {
	vi.clearAllMocks();
});

it('returns array of changed files', () => {
	// Prepare
	const mockOutput = 'src/file1.ts\nsrc/file2.ts\nREADME.md\n';
	mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(mocks.execFileSync).toHaveBeenCalledWith(
		'git',
		['show', '--name-only', '--pretty=format:', 'abc123'],
		{ cwd: '/test/path' }
	);
	expect(result).toEqual(['src/file1.ts', 'src/file2.ts', 'README.md']);
});

it('filters out empty lines in changed files', () => {
	// Prepare
	const mockOutput = 'src/file1.ts\n\n\nsrc/file2.ts\n\n';
	mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(result).toEqual(['src/file1.ts', 'src/file2.ts']);
});

it('returns empty array when getChangedFiles command fails', () => {
	// Prepare
	mocks.execFileSync.mockImplementation(() => {
		throw new Error('Git command failed');
	});

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(result).toEqual([]);
});

it('handles empty output for changed files', () => {
	// Prepare
	mocks.execFileSync.mockReturnValue(Buffer.from(''));

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(result).toEqual([]);
});

it('filters lines with only whitespace in changed files', () => {
	// Prepare
	const mockOutput = 'src/file1.ts\n   \n\t\n  \nsrc/file2.ts';
	mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(result).toEqual(['src/file1.ts', 'src/file2.ts']);
});

it('handles non-Error exceptions', () => {
	// Prepare
	mocks.execFileSync.mockImplementation(() => {
		throw 'String error';
	});

	// Act
	const result = getChangedFiles('/test/path', 'abc123');

	// Assess
	expect(result).toEqual([]);
});
