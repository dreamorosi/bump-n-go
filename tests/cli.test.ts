import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	processMonorepo: vi.fn(),
}));

vi.mock('../src/index.js', () => ({
	processMonorepo: mocks.processMonorepo,
}));

import { cli, isCliEntrypoint, main } from '../src/cli.js';

const originalArgv = process.argv;

beforeEach(() => {
	vi.clearAllMocks();
});

afterEach(() => {
	process.argv = originalArgv;
	vi.restoreAllMocks();
});

it('parses CLI flags', () => {
	expect(cli.flags).toHaveProperty('dryRun');
	expect(cli.flags).toHaveProperty('verbose');
});

it('runs processMonorepo with parsed flags', async () => {
	mocks.processMonorepo.mockResolvedValueOnce(undefined);

	await main();

	expect(mocks.processMonorepo).toHaveBeenCalledWith({
		root: process.cwd(),
		dryRun: cli.flags.dryRun,
		type: cli.flags.type,
		verbose: cli.flags.verbose,
	});
});

it('logs Error messages and exits with status 1', async () => {
	mocks.processMonorepo.mockRejectedValueOnce(new Error('boom'));
	const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	const exitSpy = vi
		.spyOn(process, 'exit')
		.mockImplementation(() => undefined as never);

	await main();

	expect(errorSpy).toHaveBeenCalledWith('Error:', 'boom');
	expect(exitSpy).toHaveBeenCalledWith(1);
});

it('logs non-Error rejections and exits with status 1', async () => {
	mocks.processMonorepo.mockRejectedValueOnce('boom');
	const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	const exitSpy = vi
		.spyOn(process, 'exit')
		.mockImplementation(() => undefined as never);

	await main();

	expect(errorSpy).toHaveBeenCalledWith('Error:', 'boom');
	expect(exitSpy).toHaveBeenCalledWith(1);
});

it('detects CLI entrypoints', () => {
	expect(isCliEntrypoint('', 'file:///repo/src/cli.ts')).toBe(false);
	expect(isCliEntrypoint('/repo/src/cli.ts', 'file:///repo/src/cli.ts')).toBe(
		true
	);
	expect(
		isCliEntrypoint('/usr/local/bin/bump-n-go', 'file:///repo/src/cli.ts')
	).toBe(true);
	expect(
		isCliEntrypoint('/usr/local/bin/other', 'file:///repo/src/cli.ts')
	).toBe(false);
});

it('does not run main when process.argv has no script path', async () => {
	process.argv = ['node'];
	vi.resetModules();
	vi.doMock('../src/index.js', () => ({
		processMonorepo: mocks.processMonorepo,
	}));

	await import('../src/cli.js');

	expect(mocks.processMonorepo).not.toHaveBeenCalled();
});

it('runs main when loaded as the CLI entrypoint', async () => {
	mocks.processMonorepo.mockResolvedValueOnce(undefined);
	process.argv = ['node', 'bump-n-go'];
	vi.resetModules();
	vi.doMock('../src/index.js', () => ({
		processMonorepo: mocks.processMonorepo,
	}));

	await import('../src/cli.js');

	expect(mocks.processMonorepo).toHaveBeenCalledTimes(1);
});
