// @vitest-environment node
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

// scripts/release.mjs decides whether a merge publishes. These tests run it
// against one small server that stands in for both npm and GitHub.
const HERE = 'a'.repeat(40);
const EARLIER = 'b'.repeat(40);
const NOTES = `# Changelog\n\n## 1.2.0\n\nIt \`works\`.\n\n### More\n\n- And more.\n\n## 1.1.0\n\nOlder.\n`;

let folder: string;
let server: Server;
let url: string;
let posted: unknown[];
let answers: Record<string, [status: number, body: unknown]>;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'release-'));
  posted = [];
  answers = { '/thing': [200, { versions: { '1.1.0': {} } }] };
  project('1.2.0', NOTES);
  server = createServer(async (request, response) => {
    const path = request.url!.replace('/repos/me/thing', '').split('?')[0]!;
    let text = '';
    for await (const part of request) text += part;
    if (request.method === 'POST') posted.push(JSON.parse(text));
    const [status, body] = answers[`${request.method} ${path}`] ??
      answers[path] ?? [404, { message: 'Not Found' }];
    response.writeHead(status).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  rmSync(folder, { recursive: true });
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

function project(version: string, changelog: string) {
  const manifest = JSON.stringify({ name: 'thing', version });
  writeFileSync(join(folder, 'package.json'), manifest);
  writeFileSync(join(folder, 'CHANGELOG.md'), changelog);
  writeFileSync(join(folder, 'output'), '');
}

async function run(...words: string[]) {
  const child = spawn(
    process.execPath,
    [resolve('scripts/release.mjs'), ...words],
    {
      cwd: folder,
      env: {
        PATH: process.env.PATH,
        npm_config_registry: url,
        GITHUB_API_URL: url,
        GITHUB_REPOSITORY: 'me/thing',
        GITHUB_SHA: HERE,
        GITHUB_OUTPUT: join(folder, 'output'),
      },
    },
  );
  let said = '';
  child.stdout.on('data', (part) => (said += part));
  child.stderr.on('data', (part) => (said += part));
  const code = await new Promise((done) => child.on('close', done));
  const output = Object.fromEntries(
    readFileSync(join(folder, 'output'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=')),
  );
  return { code, said, output };
}

const onNpm = () => {
  answers['/thing'] = [200, { versions: { '1.1.0': {}, '1.2.0': {} } }];
};
const provenance = (gitCommit: string) => {
  const statement = {
    predicate: {
      buildDefinition: { resolvedDependencies: [{ digest: { gitCommit } }] },
    },
  };
  const payload = Buffer.from(JSON.stringify(statement)).toString('base64');
  answers['/-/npm/v1/attestations/thing@1.2.0'] = [
    200,
    {
      attestations: [
        { predicateType: 'something else' },
        {
          predicateType: 'https://slsa.dev/provenance/v1',
          bundle: { dsseEnvelope: { payload } },
        },
      ],
    },
  ];
};

describe('check', () => {
  test('a version that npm does not have is published from this commit', async () => {
    const { code, output } = await run('check');
    expect(code).toBe(0);
    expect(output).toEqual({
      version: '1.2.0',
      commit: HERE,
      publish: 'true',
      release: 'true',
    });
  });

  test('a version that is out does nothing, with or without notes', async () => {
    onNpm();
    project('1.2.0', '');
    answers['/releases/tags/v1.2.0'] = [200, { id: 1 }];
    const { code, output } = await run('check');
    expect(code).toBe(0);
    expect(output).toMatchObject({ publish: 'false', release: 'false' });
  });

  test('a version on npm without a release is tagged where it was built', async () => {
    onNpm();
    provenance(EARLIER);
    const { code, output } = await run('check');
    expect(code).toBe(0);
    expect(output).toEqual({
      version: '1.2.0',
      commit: EARLIER,
      publish: 'false',
      release: 'true',
    });
  });

  test.each<[string, () => void, RegExp]>([
    ['npm is down', () => (answers['/thing'] = [503, {}]), /npm did not give an answer .*503/],
    ['npm does not know the package', () => delete answers['/thing'], /npm answered 404/],
    ['npm answers something else', () => (answers['/thing'] = [200, {}]), /no versions/],
    ['GitHub is down', () => { onNpm(); answers['/releases/tags/v1.2.0'] = [502, {}]; }, /GitHub did not give an answer/],
    ['no section', () => project('1.2.0', '# Changelog\n\n## 1.2.01\n\nOther.\n'), /no notes for 1\.2\.0/],
    ['an empty section', () => project('1.2.0', '## 1.2.0\n\n### Later\n\n## 1.1.0\n\nOlder.\n'), /no notes for 1\.2\.0/],
    ['a prerelease', () => project('1.2.0-beta.1', NOTES), /not prereleases/],
    ['a tag somewhere else', () => (answers['/git/ref/tags/v1.2.0'] = [200, { object: { sha: EARLIER } }]), /already there and points to b{40}/],
    ['published by hand', onNpm, /published by hand/],
  ])('stops, and asks for nothing: %s', async (_, arrange, reason) => {
    arrange();
    const { code, said, output } = await run('check');
    expect(said).toMatch(reason);
    expect(said).toMatch(/^::error::/m);
    expect(code).toBe(1);
    expect(output).toEqual({});
  }, 20_000); // prettier-ignore
});

describe('publish', () => {
  const tarball = () => {
    const file = join(folder, 'thing.tgz');
    writeFileSync(file, 'the package');
    return file;
  };

  test('leaves the same package that is already there', async () => {
    const integrity =
      'sha512-' +
      (await import('node:crypto'))
        .createHash('sha512')
        .update('the package')
        .digest('base64');
    answers['/thing'] = [200, { versions: { '1.2.0': { dist: { integrity } } } }]; // prettier-ignore
    const { code, said } = await run('publish', tarball());
    expect(said).toContain('npm already has this very package');
    expect(code).toBe(0);
  });

  test('stops at another package with the same version', async () => {
    answers['/thing'] = [200, { versions: { '1.2.0': { dist: { integrity: 'sha512-x' } } } }]; // prettier-ignore
    const { code, said } = await run('publish', tarball());
    expect(said).toContain('not the package that was tested');
    expect(code).toBe(1);
  });
});

describe('release', () => {
  test('makes the tag and the release with the notes of this version', async () => {
    answers['POST /releases'] = [201, {}];
    const { code } = await run('release', EARLIER);
    expect(code).toBe(0);
    expect(posted).toEqual([
      {
        tag_name: 'v1.2.0',
        target_commitish: EARLIER,
        name: 'v1.2.0',
        body: 'It `works`.\n\n### More\n\n- And more.',
      },
    ]);
  });

  test('leaves a release that is there', async () => {
    answers['/releases/tags/v1.2.0'] = [200, { id: 1 }];
    expect((await run('release', HERE)).code).toBe(0);
    expect(posted).toEqual([]);
  });

  test('says how to go on when GitHub refuses', async () => {
    const { code, said } = await run('release', EARLIER);
    expect(code).toBe(1);
    expect(said).toContain(`gh release create v1.2.0 --target ${EARLIER}`);
  });
});
