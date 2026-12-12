import { z } from "zod";
import type { ContainerContext } from "luca";
import { CommandOptionsSchema } from "luca/schemas";
import { publishRelease, testCommit } from '../scripts/lib/local-release';

export const positionals = ['tag'];

export const argsSchema = CommandOptionsSchema.extend({
  tag: z.string().optional().describe('Release tag to wait for and publish locally to npm and GitHub'),
  dryRun: z.boolean().default(false).describe('Validate and pack an existing tag without publishing'),
  waitTimeout: z.number().nonnegative().default(1800).describe('Seconds to wait for the tag, workflow, and release assets (0 checks once)'),
  pollInterval: z.number().positive().default(15).describe('Seconds between release readiness checks'),
  npmTimeout: z.number().nonnegative().default(1200).describe('Seconds to wait for npm to show a version it accepted'),
  skipTests: z
    .boolean()
    .optional()
    .describe("Skip running tests before release"),
});

async function release(
  options: z.infer<typeof argsSchema>,
  context: ContainerContext,
) {
  const container = context.container as any;
  if (options.tag) return publishRelease(container, options.tag, options.dryRun, options);
  if (options.dryRun) throw new Error('Pass an existing tag with --dry-run');
  const proc = container.feature("proc");
  const ui = container.feature("ui");

  // Pin the commit now. Another session may commit to this checkout while the
  // tests run, and the tag must name what was tested.
  const git = async (...args: string[]) => {
    const result = await proc.spawnAndCapture('git', args, { silent: true });
    if (result.exitCode !== 0) throw new Error(`git ${args[0]} failed:\n${result.stderr}`);
    return result.stdout.trim();
  };
  const sha = await git('rev-parse', '--verify', 'HEAD^{commit}');
  const version = JSON.parse(await git('show', `${sha}:package.json`)).version;
  const tag = `v${version}`;

  ui.banner(`Luca Release ${tag}`);

  // Check if tag already exists
  const tagCheck = await proc.spawnAndCapture('git', ['tag', '-l', tag], {
    silent: true,
  });
  if (tagCheck.stdout.trim() === tag) {
    return publishRelease(container, tag, false, options);
  }

  if (!options.skipTests) {
    console.log(`\n→ Testing ${sha.slice(0, 7)} in an isolated directory...`);
    await testCommit(container, sha);
  }

  // Create and push git tag — triggers the GitHub Actions release workflow
  console.log(`\n→ Creating tag ${tag} on ${sha.slice(0, 7)}...`);
  const tagResult = await proc.spawnAndCapture(
    'git', ['tag', '-a', tag, sha, '-m', `Release ${tag}`],
    { silent: true },
  );
  if (tagResult.exitCode !== 0) {
    console.error(`Failed to create tag:\n${tagResult.stderr}`);
    throw new Error('Failed to create tag');
  }

  console.log(`→ Pushing tag ${tag}...`);
  const pushResult = await proc.spawnAndCapture('git', ['push', 'origin', tag], {
    silent: true,
  });
  if (pushResult.exitCode !== 0) {
    console.error(`Failed to push tag:\n${pushResult.stderr}`);
    throw new Error('Failed to push tag');
  }

  console.log(
    `\n✓ Tag ${tag} pushed. GitHub Actions will build, sign, and create the draft release.`,
  );
  console.log(`  https://github.com/soederpop/luca/actions`);
  await publishRelease(container, tag, false, options);
}

export default {
  description: "Create or resume a release, wait for its binaries, and publish locally to npm and GitHub",
  positionals,
  argsSchema,
  handler: release,
};
