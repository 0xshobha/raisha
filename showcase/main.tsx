/// <reference types="vite/client" />
import { Decision, Restart } from './Decision';
import { Night } from './Night';
import { Issue } from './IssueForm';
import { estimateMinutes as proposedMinutes } from '../runs/proposal/estimate.mjs';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { RaishaMark } from '../src/RaishaMark.tsx';
import { Desk } from './Desk';
import { Contract } from './Contract';
import { Workflows } from './Workflows';
import { cases } from '../sample/cases.json';
import { estimateMinutes } from '../sample/estimate.mjs';
import { examples } from '../service/examples';

function Checks() {
  const [show, setShow] = useState(false);
  const rows = show
    ? cases.map(({ input, expected }) => ({
        input,
        expected,
        before: estimateMinutes(input),
        after: proposedMinutes(input),
      }))
    : [];
  const passed = rows.filter((r) => r.expected === r.after).length;
  return (
    <>
      {createPortal(<RaishaMark />, document.getElementById('mark')!)}
      {createPortal(<Desk passed={show && passed === cases.length} />, document.getElementById('scene')!)}
      <button className="cta" onClick={() => setShow(!show)} aria-expanded={show}>
        {show ? 'Reset comparison' : 'Run all seven tests'}
      </button>
      <p role="status">
        {show &&
          `Original failed ${rows.filter((r) => r.before !== r.expected).length} tests. Proposal passed ${passed} of ${rows.length}. Held during the original review. The later PR check passed.`}
      </p>
      {show && (
        <table>
          <caption>Delivery estimate in minutes</caption>
          <thead>
            <tr>
              <th>Seconds</th>
              <th>Expected</th>
              <th>Original</th>
              <th>Proposal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.input}>
                <th>{r.input}</th>
                <td>{r.expected}</td>
                <td>
                  {r.before} {r.before !== r.expected ? '✕' : '✓'}
                </td>
                <td>
                  {r.after} {r.after === r.expected ? '✓' : '✕'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
createRoot(document.getElementById('checks')!).render(<Checks />);
document.querySelector('#transcript')!.textContent = examples[0].speech;
const audio = document.querySelector('audio')!;
const listen = document.querySelector<HTMLButtonElement>('#listen')!;
listen.hidden = false;
audio.hidden = true;
listen.onclick = () => {
  if (audio.paused)
    audio.play().catch(() => {
      audio.hidden = false;
      listen.textContent = 'Audio unavailable. Read below';
      document.querySelector('details')!.open = true;
      location.hash = 'transcript';
    });
  else audio.pause();
};
audio.onplaying = () => {
  listen.textContent = 'Ⅱ  Pause brief';
};
audio.onpause = () => {
  listen.textContent = audio.ended ? '▶  Replay brief' : '▶  Resume brief';
};
createRoot(document.getElementById('lab')!).render(<Contract />);

document.addEventListener(
  'play',
  (event) => {
    if (event.target instanceof HTMLAudioElement)
      for (const other of document.querySelectorAll('audio')) if (other !== event.target) other.pause();
  },
  true,
);
createRoot(document.getElementById('workflows')!).render(<Workflows />);
createRoot(document.getElementById('intake')!).render(<Issue />);
createRoot(document.getElementById('night')!).render(<Night />);
createRoot(document.getElementById('decision')!).render(<Decision />);
createRoot(document.getElementById('recovery')!).render(<Restart />);
