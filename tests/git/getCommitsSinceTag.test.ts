import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCommitsSinceTag } from '../../src/git.js';
import { createRawCommit } from '../helpers';

// Mocks need to be hoisted to the top level
const mocks = vi.hoisted(() => ({
	execFileSync: vi.fn(),
}));

// Mock must be at the top level
vi.mock('node:child_process', () => ({
	execFileSync: mocks.execFileSync,
}));

describe('getCommitsSinceTag', () => {
	const testPath = '/test/path';

	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe('successful git operations', () => {
		it('parses commits correctly with tag', () => {
			// Prepare
			const mockOutput =
				'abc123\nfeat: add new feature\nDetailed description\nof the feature\n\0def456\nfix: bug fix\nBug description\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(mocks.execFileSync).toHaveBeenCalledWith(
				'git',
				['log', 'v1.0.0..HEAD', '-z', '--pretty=format:%H%n%s%n%b'],
				{ cwd: testPath }
			);
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: add new feature',
					body: 'Detailed description\nof the feature',
				}),
				createRawCommit({
					hash: 'def456',
					subject: 'fix: bug fix',
					body: 'Bug description',
				}),
			]);
		});

		it('parses commits correctly without tag (all commits)', () => {
			// Prepare
			const mockOutput = 'abc123\nfeat: initial commit\nFirst commit\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, null);

			// Assess
			expect(mocks.execFileSync).toHaveBeenCalledWith(
				'git',
				['log', '-z', '--pretty=format:%H%n%s%n%b'],
				{ cwd: testPath }
			);
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: initial commit',
					body: 'First commit',
				}),
			]);
		});
	});

	describe('commit body handling', () => {
		it('handles commits with no body', () => {
			// Prepare
			const mockOutput = 'abc123\nfeat: simple commit\n\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: simple commit',
					body: '',
				}),
			]);
		});

		it('handles commits with multiline body', () => {
			// Prepare
			const mockOutput =
				'abc123\nfeat: complex feature\n\nThis is a detailed\nmultiline description\n\nwith multiple paragraphs\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: complex feature',
					body: 'This is a detailed\nmultiline description\n\nwith multiple paragraphs',
				}),
			]);
		});

		it('preserves commit bodies containing the old sentinel text', () => {
			// Prepare
			const mockOutput = 'abc123\nfeat: sentinel body\nline one\n==END==\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: sentinel body',
					body: 'line one\n==END==',
				}),
			]);
		});
	});

	describe('edge cases', () => {
		it('filters out empty chunks', () => {
			// Prepare
			const mockOutput =
				'abc123\nfeat: commit\nbody\n\0\0def456\nfix: another\nbody2\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: 'feat: commit',
					body: 'body',
				}),
				createRawCommit({
					hash: 'def456',
					subject: 'fix: another',
					body: 'body2',
				}),
			]);
		});

		it('handles empty git log output', () => {
			// Prepare
			mocks.execFileSync.mockReturnValue(Buffer.from(''));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([]);
		});

		it('handles commits with empty subjects', () => {
			// Prepare
			const mockOutput = 'abc123\n\nEmpty subject commit\n';
			mocks.execFileSync.mockReturnValue(Buffer.from(mockOutput));

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([
				createRawCommit({
					hash: 'abc123',
					subject: '',
					body: 'Empty subject commit',
				}),
			]);
		});
	});

	describe('error handling', () => {
		it('returns empty array when git command fails with tag', () => {
			// Prepare
			mocks.execFileSync.mockImplementation(() => {
				throw new Error('Git command failed');
			});

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(mocks.execFileSync).toHaveBeenCalledWith(
				'git',
				['log', 'v1.0.0..HEAD', '-z', '--pretty=format:%H%n%s%n%b'],
				{ cwd: testPath }
			);
			expect(result).toEqual([]);
		});

		it('returns empty array when git command fails without tag', () => {
			// Prepare
			mocks.execFileSync.mockImplementation(() => {
				throw new Error('Git command failed');
			});

			// Act
			const result = getCommitsSinceTag(testPath, null);

			// Assess
			expect(mocks.execFileSync).toHaveBeenCalledWith(
				'git',
				['log', '-z', '--pretty=format:%H%n%s%n%b'],
				{ cwd: testPath }
			);
			expect(result).toEqual([]);
		});

		it('handles non-Error exceptions with tag', () => {
			// Prepare
			mocks.execFileSync.mockImplementation(() => {
				throw 'String error';
			});

			// Act
			const result = getCommitsSinceTag(testPath, 'v1.0.0');

			// Assess
			expect(result).toEqual([]);
		});

		it('handles non-Error exceptions without tag', () => {
			// Prepare
			mocks.execFileSync.mockImplementation(() => {
				throw 'String error';
			});

			// Act
			const result = getCommitsSinceTag(testPath, null);

			// Assess
			expect(result).toEqual([]);
		});
	});
});
