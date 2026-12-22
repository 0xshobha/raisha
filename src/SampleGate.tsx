// Pinned receipts for the matched saved sample only. Never use these for a live decision.
const repo = 'https://github.com/0xshobha/raisha';
const release = 'aeeb36dd9b1b1c13d5a596016846bbe480eb22ef';
const analysis = '7941174d-30fa-44ae-8450-3efcff09612c';

export function SampleGate() {
  return (
    <>
      <p>
        <strong>18 Dec · Candidate passed SonarQube.</strong>{' '}
        <a href={repo + '/runs/155236232531'}>Check 1c40191</a>
        {' · '}
        <a href={repo + '/commit/1c40191fb9104808e12ff47b1235a6e89405e882'}>Reviewed patch</a>. Human review
        only.
      </p>
      <section className="releaseReceipt" aria-label="Separate main release">
        <strong>21 Dec 2026 · Main passed SonarQube</strong>
        <p>
          <a href={repo + '/commit/' + release}>Main aeeb36d</a>
          {' · '}
          <a href={'https://sonarcloud.io/api/qualitygates/project_status?analysisId=' + analysis}>
            Exact gate result
          </a>
          {' · '}
          <a href="https://raisha.onrender.com/api/quality">Check latest main</a>
        </p>
        <p>This snapshot covers the Raisha app. The original patch decision below stays on record.</p>
        <details>
          <summary>What the three coverage numbers measure</summary>
          <p>
            <a href={repo + '/actions/runs/50789162831/job/156734745197'}>85.08% of lines</a> · c8 counted
            12,851 of 15,104 lines in CI.
          </p>
          <p>
            <a href="https://sonarcloud.io/summary/overall?id=0xshobha_raisha&amp;branch=main">
              84.2% overall
            </a>{' '}
            · SonarQube combines lines and conditions. The dashboard follows main.
          </p>
          <p>
            <a href={'https://sonarcloud.io/api/qualitygates/project_status?analysisId=' + analysis}>
              86.1% on new code
            </a>{' '}
            · the gate measured changes against its baseline.
          </p>
          <code>{release}</code>
        </details>
      </section>
    </>
  );
}
