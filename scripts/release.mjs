// The steps of .github/workflows/publish.yml that decide something. Releasing
// is described in CONTRIBUTING.md. It needs nothing but Node, so the job that
// may publish installs no packages.
//
//   check               what is left to do for the version in package.json
//   publish <tarball>   puts exactly this file on npm, unless it is there
//   wait [integrity]    until npm hands out this version, with this integrity
//   release <commit>    the tag and the GitHub release, with the changelog's notes
//
// npm_config_registry and GITHUB_API_URL point it at other servers for a trial.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = `v${version}`;
const npm = (
  process.env.npm_config_registry || 'https://registry.npmjs.org'
).replace(/\/+$/, '');
const github = `${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${process.env.GITHUB_REPOSITORY}`;

class Stop extends Error {}

function output(values) {
  for (const [key, value] of Object.entries(values)) {
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

/** The answer, whatever its status, unless the server is down: no answer is never read as "no". */
async function ask(who, url, init) {
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const signal = AbortSignal.timeout(30_000);
      const response = await fetch(url, { ...init, signal });
      if (response.status < 500 && response.status !== 429)
        return {
          status: response.status,
          body: Buffer.from(await response.arrayBuffer()),
        };
      problem = `it answered ${response.status}`;
    } catch (error) {
      problem = String(error.cause?.message || error.cause?.code || error);
    }
    if (attempt === 3)
      throw new Stop(
        `${who} did not give an answer (${problem}), so it is not known what is left to do. Run this again when it is back.`,
      );
    await sleep(attempt * 1000);
  }
}

function json({ status, body }, who, what) {
  if (status !== 200)
    throw new Stop(`${who} answered ${status} when asked for ${what}.`);
  return JSON.parse(body);
}

/** This version as npm has it, or undefined. */
async function onNpm(fresh = true) {
  const { versions } = json(
    // npm's caches keep an answer for five minutes; `write=true` goes past
    // them. The short form is what `npm install` reads.
    fresh
      ? await ask('npm', `${npm}/${name}?write=true`)
      : await ask('npm', `${npm}/${name}`, {
          headers: { accept: 'application/vnd.npm.install-v1+json' },
        }),
    'npm',
    name,
  );
  if (!versions) throw new Stop(`npm's answer for ${name} has no versions.`);
  return versions[version];
}

/** The commit that npm's provenance says this version was built from. */
async function builtFrom() {
  const answer = await ask(
    'npm',
    `${npm}/-/npm/v1/attestations/${name}@${version}`,
  );
  if (answer.status !== 404) {
    const provenance = json(answer, 'npm', 'the provenance').attestations.find(
      (each) => each.predicateType === 'https://slsa.dev/provenance/v1',
    );
    const statement =
      provenance &&
      JSON.parse(Buffer.from(provenance.bundle.dsseEnvelope.payload, 'base64'));
    for (const source of statement?.predicate.buildDefinition
      .resolvedDependencies ?? [])
      if (/^[0-9a-f]{40}$/.test(source.digest?.gitCommit))
        return source.digest.gitCommit;
  }
  throw new Stop(
    `${version} is on npm without a GitHub release, and npm does not say which commit it was built from. If it was published by hand, make its tag and release by hand too.`,
  );
}

function askGitHub(path, init = {}) {
  return ask('GitHub', `${github}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(process.env.GITHUB_TOKEN && {
        authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      }),
    },
  });
}

async function isReleased() {
  const answer = await askGitHub(`/releases/tags/${tag}`);
  if (answer.status === 404) return false;
  return Boolean(json(answer, 'GitHub', `the release ${tag}`));
}

/** A release takes a tag that is already there as it is, wherever it points. */
async function refuseOtherTag(commit) {
  const answer = await askGitHub(`/git/ref/tags/${tag}`);
  if (answer.status === 404) return;
  const { sha } = json(answer, 'GitHub', `the tag ${tag}`).object;
  if (sha !== commit)
    throw new Stop(
      `The tag ${tag} is already there and points to ${sha}, not to ${commit}.`,
    );
}

/** This version's section of CHANGELOG.md, without its heading. */
function notes() {
  const [, ...sections] = `\n${readFileSync('CHANGELOG.md', 'utf8')}`
    .replaceAll('\r\n', '\n')
    .split(/\n## /);
  const section = sections.find((each) => each.split('\n')[0].trim() === version); // prettier-ignore
  const text = section?.slice(section.indexOf('\n')).trim() ?? '';
  if (!text.replace(/^#.*$/gm, '').trim())
    throw new Stop(
      `CHANGELOG.md has no notes for ${version}. Write them there, under the heading "## ${version}".`,
    );
  return text;
}

const commands = {
  async check() {
    if (!/^\d+\.\d+\.\d+$/.test(version))
      throw new Stop(
        `package.json has version ${version}. Only versions like 2.1.0 are published, not prereleases.`,
      );
    const published = await onNpm();
    if (published && (await isReleased())) {
      output({ version, publish: false, release: false });
      return `${version} is already on npm and has its GitHub release. There is nothing to publish.`;
    }
    notes();
    const commit = published ? await builtFrom() : process.env.GITHUB_SHA;
    await refuseOtherTag(commit);
    output({ version, commit, publish: !published, release: true });
    return published
      ? `${version} is on npm but has no GitHub release yet. Its commit is ${commit}.`
      : `${version} is not on npm yet. It is tested and then published from ${commit}.`;
  },

  async publish(tarball) {
    const digest = createHash('sha512').update(readFileSync(tarball));
    const integrity = `sha512-${digest.digest('base64')}`;
    const published = await onNpm();
    if (published && published.dist.integrity !== integrity)
      throw new Stop(
        `npm already has a ${version}, and it is not the package that was tested here.`,
      );
    // Given a file, npm runs none of the package's scripts. `verbose` is what
    // makes it say why npm refused the sign-in, if it did.
    if (!published)
      try {
        execFileSync(
          'npm',
          [
            'publish',
            resolve(tarball),
            '--ignore-scripts',
            '--loglevel=verbose',
          ],
          { stdio: 'inherit' },
        );
      } catch {
        throw new Stop(
          `npm did not publish ${version}; its reason is above. If that is ENEEDAUTH, npm does not trust this workflow: CONTRIBUTING.md, "Releasing", says how to set that up. Then run the failed jobs again.`,
        );
      }
    output({ integrity });
    return published
      ? `npm already has this very package as ${version}.`
      : `Published ${name}@${version} (${integrity}).`;
  },

  async wait(integrity) {
    const until = Date.now() + 10 * 60_000;
    for (;;) {
      const published = await onNpm(false);
      if (published && integrity && published.dist.integrity !== integrity)
        throw new Stop(
          `npm hands out a ${version} that is not the package that was tested.`,
        );
      if (published) {
        const file = await ask('npm', published.dist.tarball);
        if (file.status === 200) return `npm hands out ${name}@${version}.`;
      }
      if (Date.now() > until)
        throw new Stop(
          `npm took ${name}@${version} but does not hand it out after 10 minutes. Run the failed jobs again later.`,
        );
      await sleep(10_000);
    }
  },

  async release(commit) {
    const body = notes();
    if (await isReleased()) return `${tag} already has its GitHub release.`;
    await refuseOtherTag(commit);
    const { status, body: said } = await askGitHub('/releases', {
      method: 'POST',
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: commit,
        name: tag,
        body,
      }),
    });
    // GitHub lets no workflow tag a commit whose workflow files differ from
    // those on master now, and answers 403 or 404 without saying so.
    if (status !== 201)
      throw new Stop(
        `GitHub refused the release (${status}): ${said.toString().replace(/\s+/g, ' ').slice(0, 300)} If a file in .github/workflows has changed on master since ${commit}, no workflow may tag that commit. Make the release by hand then: gh release create ${tag} --target ${commit} --title ${tag} --notes-file NOTES.md`,
      );
    return `Tagged ${commit} as ${tag} and made its GitHub release.`;
  },
};

const [command, argument] = process.argv.slice(2);
try {
  if (!Object.hasOwn(commands, command ?? ''))
    throw new Stop(`Usage: release.mjs ${Object.keys(commands).join(' | ')}`);
  console.log(`::notice::${await commands[command](argument)}`);
} catch (error) {
  // `::error::` puts the reason on the run's own page.
  console.log(`::error::${error instanceof Stop ? error.message : (error.stack ?? error).toString().replaceAll('\n', '%0A')}`); // prettier-ignore
  process.exitCode = 1;
}
