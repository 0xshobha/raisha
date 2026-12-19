export const recordedChecks = [
  { id: '154481752578', sha: 'fb96b5cc9ad744c4fc21f67bab2eafe384cc1250' },
  { id: '154487063292', sha: 'f61cbb621302a1daafc84ffdeba9e80196aecb96' },
];
const origin = 'https://github.com/0xshobha/raisha/runs/';

export async function readCheck(id: string, sha: string, request = fetch) {
  if (!/^[1-9]\d{0,15}$/.test(id) || !/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid check reference');
  const r = await request('https://api.github.com/repos/0xshobha/raisha/check-runs/' + id, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error('GitHub unavailable');
  const data = await r.json();
  if (
    String(data?.id) !== id ||
    data.html_url !== origin + id ||
    data.head_sha !== sha ||
    data.app?.id !== 12526 ||
    data.app.slug !== 'sonarqubecloud' ||
    data.status !== 'completed'
  )
    throw Error('Unmatched SonarQube check');
  const { conclusion, completed_at: at } = data;
  if (
    (conclusion !== 'success' && conclusion !== 'failure') ||
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at))
  )
    throw Error('Incomplete result');
  const title = conclusion === 'success' ? 'Quality Gate passed' : 'Quality Gate failed';
  if (data.output?.title !== title) throw Error('No gate decision');
  return { sha, url: origin + id, at: new Date(at).toISOString(), title };
}

export async function history(request = fetch) {
  const [first, last] = await Promise.all(recordedChecks.map(({ id, sha }) => readCheck(id, sha, request)));
  if (first.at >= last.at) throw Error('Out of order');
  return [first, last];
}
