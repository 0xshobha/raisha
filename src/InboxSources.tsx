import type { Workspace } from './workspace.ts';
import { useState } from 'react';
import { nextRunLabel, routineTime } from './time.ts';
import { Cloud, Mail, MessagesSquare, Send, Hash, KeyRound } from 'lucide-react';
import { parseDesktop, parseDiscordChannel, parsePair } from './source-files.ts';
import { feeds, names, type SlackMatch, type Feed, type AgendaView } from './agenda-types.ts';

type Submit = (
  action: object,
  reading?: boolean,
  onMatch?: (match: SlackMatch) => void,
) => Promise<boolean>;
export function Unlock({ submit, busy }: { submit: Submit; busy: boolean }) {
  const [manual, toggle] = useState(false);
  const [error, fail] = useState('');
  return (
    <form
      className="pairing"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        fail('');
        const file = data.get('file');
        try {
          const key =
            file instanceof File ? parsePair(file.name, await readSmall(file, 64)) : data.get('key');
          await submit({ action: 'pair', key });
        } catch {
          fail('Select the original pair file in your private vault.');
        }
      }}
    >
      <strong>
        <KeyRound /> Pair this browser
      </strong>
      <p>
        Choose the <code>pair</code> file from your Raisha vault. Its key stays on this computer. After
        pairing, opening your agenda requires this key every 24 hours and after a restart.
      </p>
      {manual ? (
        <input
          key="text"
          type="password"
          name="key"
          required
          aria-label="Local pairing key"
          placeholder="Local pairing key"
          autoComplete="off"
        />
      ) : (
        <label>
          Private pairing file
          <input key="file" type="file" name="file" required />
        </label>
      )}
      {error && (
        <p role="alert" className="routine-error">
          {error}
        </p>
      )}
      <div className="routine-actions">
        <button type="submit" className="primary" disabled={busy}>
          Unlock
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            fail('');
            toggle(!manual);
          }}
        >
          {manual ? 'Choose a file' : 'Enter key instead'}
        </button>
      </div>
    </form>
  );
}
async function readSmall(file: File, max: number) {
  if (!file.size || file.size > max) throw Error('Invalid file size');
  return file.text();
}

const setup = {
  gmail: [
    'Google Cloud',
    'https://console.cloud.google.com/auth/clients',
    'Enable Gmail API. Create a Desktop app and add your address as a test user. Use the same browser to finish sign-in.',
  ],
  telegram: [
    'BotFather',
    'https://t.me/BotFather',
    'Create a dedicated bot and open its private chat. You can link it without looking up your numeric ID.',
  ],
  discord: [
    'Discord Developer Portal',
    'https://discord.com/developers/applications',
    'Use a bot that shares a server with you. Turn on Developer Mode to copy your user ID. Open a private chat with the bot and copy the chat address or a message link.',
  ],
  slack: [
    'Slack apps',
    'https://api.slack.com/apps',
    'Install a bot with im:read and im:history. Allow messages in App Home. Copy your member ID from your profile and the D-prefixed channel ID from the bot DM link.',
  ],
};
const checked = {
  gmail: 'Mailbox and starred list accessible.',
  telegram: 'Bot identity confirmed. No webhook set.',
  discord: 'Discord bot and DM recipient confirmed.',
  slack: 'Slack bot and DM recipient confirmed.',
};
const guides = {
  gmail:
    'Save the subjects of up to 12 recent starred messages. Google grants access to metadata across your mailbox. Raisha skips bodies and attachments.',
  telegram:
    'Read text sent by you to a dedicated bot. Polling consumes the bot’s update queue, including skipped updates. Use a bot with no webhook or other reader.',
  discord:
    'Import your text from the latest 50 messages in a one-to-one bot conversation. Group and server channels are rejected.',
  slack:
    'Start with the latest 15 messages in your bot conversation. Later syncs catch up 15 at a time. It needs im:read and im:history.',
};
function DiscordChannel() {
  const [text, setText] = useState('');
  const channel = parseDiscordChannel(text);
  const problem = 'Paste a private discord.com/channels/@me/ link or enter the numeric channel ID.';
  const invalid = text.length > 0 && !channel;
  return (
    <>
      <label>
        Discord DM link or channel ID
        <input
          name="channel"
          required
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          value={text}
          aria-invalid={invalid}
          aria-describedby="discord-channel-note"
          onChange={(e) => {
            const value = e.currentTarget.value;
            e.currentTarget.setCustomValidity(value && !parseDiscordChannel(value) ? problem : '');
            setText(value);
          }}
        />
      </label>
      <p id="discord-channel-note" role="status" className={invalid ? 'routine-error' : undefined}>
        {invalid
          ? problem
          : channel
            ? 'Channel ID · ' + channel
            : 'Raisha extracts the ID without opening the link.'}
      </p>
    </>
  );
}
function Settings({
  feed,
  busy,
  submit,
  close,
}: {
  feed: Feed;
  busy: boolean;
  submit: Submit;
  close: () => void;
}) {
  const google = feed === 'gmail';
  const [manual, toggle] = useState(false);
  const [error, fail] = useState('');
  const [portal, href, help] = setup[feed];
  const [match, found] = useState<SlackMatch>();
  const [phrase] = useState(() =>
    feed === 'telegram' ? 'raisha-' + crypto.randomUUID().replaceAll('-', '') : '',
  );
  const ownerLabel = {
    telegram: 'Private numeric chat ID',
    discord: 'Your Discord user ID',
    slack: 'Your Slack member ID',
    gmail: '',
  }[feed];
  return (
    <form
      className="source-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const config: Record<string, FormDataEntryValue | boolean> = Object.fromEntries(
          new FormData(e.currentTarget),
        );
        if (feed === 'discord') config.channel = parseDiscordChannel(String(config.channel));
        if (google) config.remember = Boolean(config.remember);
        fail('');
        if (google && config.file instanceof File) {
          try {
            const { id, secret } = parseDesktop(await readSmall(config.file, 16384));
            delete config.file;
            Object.assign(config, { id, secret });
          } catch {
            fail('Choose the original JSON download for a Google Desktop app.');
            return;
          }
        }
        if (feed === 'telegram') {
          if (manual) config.channel = config.owner;
          else config.phrase = phrase;
        }
        if (await submit({ action: 'connect', feed, config })) close();
      }}
    >
      <p>
        <a target="_blank" rel="noreferrer" href={href}>
          {portal} ↗
        </a>{' '}
        · {help}
      </p>
      {google ? (
        <>
          <p>
            Local callback <code>{location.origin}/connect/google</code>
          </p>
          <label>
            Gmail address
            <input name="email" type="email" required />
          </label>
          {manual ? (
            <>
              <label>
                Desktop client ID
                <input name="id" autoComplete="off" required />
              </label>
              <label>
                Desktop client secret
                <input name="secret" type="password" autoComplete="off" required />
              </label>
            </>
          ) : (
            <label>
              Desktop OAuth JSON
              <input type="file" name="file" required accept=".json,application/json" />
            </label>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              fail('');
              toggle(!manual);
            }}
          >
            {manual ? 'Choose a JSON file' : 'Enter client details instead'}
          </button>
          <label>
            <input type="checkbox" name="remember" /> Keep the desktop client and email in my private vault
            if sign-in is interrupted
          </label>
          {error && (
            <p role="alert" className="routine-error">
              {error}
            </p>
          )}
        </>
      ) : (
        <>
          {feed === 'slack' && (
            <>
              <label>
                Bot user OAuth token (xoxb-)
                <input
                  type="password"
                  name="token"
                  required
                  autoComplete="off"
                  onChange={() => found(undefined)}
                />
              </label>
              <button
                type="button"
                className="outlined"
                disabled={busy}
                onClick={async (e) => {
                  const data = new FormData(e.currentTarget.form!);
                  const token = data.get('token'),
                    owner = data.get('owner');
                  found(undefined);
                  await submit({ action: 'discoverSlack', token, owner }, false, found);
                }}
              >
                Find my Slack DM
              </button>
              <p role="status">
                {match
                  ? 'One DM found. Check that both IDs are yours before saving.'
                  : 'Enter your member ID to narrow the search. Leave it blank for a bot with just one DM. This check skips message history.'}
              </p>
            </>
          )}
          {feed === 'telegram' && !manual ? (
            <div className="bot-phrase">
              <p>
                Send this code directly to your bot. Keep it private. Raisha checks pending updates without
                clearing them or importing tasks.
              </p>
              <code>{phrase}</code>
            </div>
          ) : (
            <label>
              {ownerLabel}
              <input
                key={match?.owner}
                defaultValue={match?.owner}
                name="owner"
                required
                autoComplete="off"
              />
            </label>
          )}
          {feed === 'telegram' && (
            <button type="button" disabled={busy} onClick={() => toggle(!manual)}>
              {manual ? 'Use a private code' : 'Enter numeric ID instead'}
            </button>
          )}
          {feed === 'discord' && <DiscordChannel />}
          {feed === 'slack' && (
            <label>
              Direct message channel ID
              <input
                key={match?.channel}
                defaultValue={match?.channel}
                name="channel"
                autoComplete="off"
                required
              />
            </label>
          )}
          {feed !== 'slack' && (
            <label>
              Bot token
              <input type="password" name="token" required autoComplete="off" />
            </label>
          )}
        </>
      )}
      <p>
        Secrets stay in your local vault. Imported titles remain in your agenda when you disconnect.
        Recurring imports start only when you enable them.
      </p>
      <div className="routine-actions">
        <button className="primary" type="submit" disabled={busy}>
          {google
            ? 'Continue with Google'
            : feed === 'telegram' && !manual
              ? 'Find my chat'
              : 'Save connection'}
        </button>
        <button type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
export function InboxSources({
  view,
  submit,
  busy,
  workspace,
}: {
  workspace?: Workspace;
  view: AgendaView;
  submit: Submit;
  busy: boolean;
}) {
  const [form, choose] = useState<Feed>();
  return (
    <>
      <p>
        Turn your starred mail and private messages into local tasks. Replies and local checks are optional.
        Messages cannot edit files or start a model.
      </p>
      {!view.vault ? (
        <div className="pairing">
          <strong>
            <Cloud /> A private folder is needed
          </strong>
          <p>
            Start Raisha with RAISHA_VAULT set to an owner-only directory outside the repository. The
            service creates a pairing key there.
          </p>
        </div>
      ) : !view.paired ? (
        <Unlock submit={submit} busy={busy} />
      ) : (
        <button
          className="outlined"
          type="button"
          disabled={busy}
          onClick={() => submit({ action: 'lock' })}
        >
          Lock personal data
        </button>
      )}
      {feeds.map((feed) => {
        const job = view.jobs[feed],
          configured = view.connected[feed];
        const staged = feed === 'gmail' && view.desktopSaved && !configured;
        const now = Date.now();
        const next = nextRunLabel(job, now);
        const active = !!job.lease && job.lease.until > now;
        const { retryAt } = job;
        const waiting = !!retryAt && retryAt > now;
        const awaitingMessage = feed === 'telegram' && !view.alerts.verified;
        const Icon = { gmail: Mail, discord: MessagesSquare, telegram: Send, slack: Hash }[feed];
        return (
          <article key={feed} className="day-routine" aria-label={names[feed]}>
            <div className="routine-header">
              <strong>
                <Icon />
                {names[feed]}
              </strong>
              <small>
                {configured
                  ? !job.enabled
                    ? 'Paused'
                    : job.finished && now - job.finished > job.period * 120000
                      ? 'Stale'
                      : 'Scheduled'
                  : staged
                    ? 'Waiting for Google'
                    : 'Not connected'}
              </small>
            </div>
            {configured && (
              <p>
                Saved ·{' '}
                {job.error || job.check?.error
                  ? 'Verification needs attention'
                  : job.finished || job.check
                    ? 'Verified'
                    : 'Unverified'}{' '}
                · Last import{' '}
                {job.finished
                  ? new Date(job.finished).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'
                  : 'not recorded'}
              </p>
            )}
            <p>{guides[feed]}</p>
            {configured && job.enabled && (
              <div className="routine-meta">
                <span>Auto-sync every {job.period} min</span>
                {next && <span>{next}</span>}
              </div>
            )}
            {configured && job.result && <p>Import result · {job.result}</p>}
            {configured && job.check && !active && (
              <p role="status" className={job.check.error ? 'routine-error' : 'connection-ok'}>
                {job.check.error || checked[feed]} ·{' '}
                {new Date(job.check.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
              </p>
            )}
            {active && (
              <p role="status">
                {job.lease?.cancelled
                  ? 'Stopping…'
                  : job.lease?.checking
                    ? 'Testing access without importing…'
                    : 'Importing in the background…'}
              </p>
            )}
            {waiting && <p>Manual retry after {routineTime(retryAt)}</p>}
            {job.error && (
              <p role="status" className="routine-error">
                Import status. {job.error}
              </p>
            )}
            {configured && feed !== 'gmail' && view.paired && (
              <>
                {job.repliesSince && (
                  <p>
                    Replies on · Send !tasks for references, !plan for focus blocks or !voice plan for
                    audio. Use !help to manage tasks from this DM. Titles stay private.
                  </p>
                )}
                {job.repliesSince && workspace && (
                  <details>
                    <summary>
                      Local checks ·{' '}
                      {job.contractAccess
                        ? job.contractAccess.digest === workspace.digest
                          ? 'On'
                          : 'Source changed'
                        : 'Off'}
                    </summary>
                    <p>
                      Send !check or !voice check to run the approved contract in a sandbox. Only case
                      counts return to this DM. Requests expire after 15 minutes.
                    </p>
                    {workspace.digest && (
                      <p>
                        {workspace.sample ? 'Sample' : 'Current contract'} · {workspace.source} ·{' '}
                        {workspace.cases} cases · <code>{workspace.digest.slice(0, 10)}</code>
                      </p>
                    )}
                    {job.contractAccess && job.contractAccess.digest !== workspace.digest && (
                      <p>Checks are on hold. Stop access before approving new files.</p>
                    )}
                    {!job.contractAccess && (!workspace.digest || !workspace.sandbox) && (
                      <p>Check the source and sandbox in Workspace.</p>
                    )}
                    <div className="routine-actions">
                      <button
                        type="button"
                        disabled={
                          busy ||
                          (!job.contractAccess && (active || !workspace.digest || !workspace.sandbox))
                        }
                        onClick={() =>
                          submit({
                            action: 'contractAccess',
                            feed,
                            digest: job.contractAccess ? null : workspace.digest,
                          })
                        }
                      >
                        {job.contractAccess ? 'Stop DM checks' : 'Allow checks for this DM'}
                      </button>
                    </div>
                  </details>
                )}
                {job.replyStatus && <p role="status">{job.replyStatus}</p>}
              </>
            )}
            {configured && feed === 'telegram' && view.paired && (
              <TelegramAlerts view={view} busy={busy} submit={submit} />
            )}
            {view.paired && (
              <div className="routine-actions">
                {feed === 'gmail' && (staged || configured) && (
                  <button
                    type="button"
                    disabled={busy || active}
                    onClick={() => submit({ action: 'connect', feed, config: { saved: true } })}
                  >
                    {staged ? 'Resume Google sign-in' : 'Renew Google access'}
                  </button>
                )}
                {staged ? (
                  <button type="button" disabled={busy} onClick={() => choose(feed)}>
                    Forget desktop client
                  </button>
                ) : configured ? (
                  <>
                    <button
                      type="button"
                      disabled={busy || waiting || active}
                      onClick={() => submit({ action: 'verify', feed })}
                    >
                      Test connection
                    </button>
                    <button
                      type="button"
                      className="outlined"
                      disabled={busy || waiting || active}
                      onClick={() => submit({ action: 'sync', feed })}
                    >
                      Import now
                    </button>
                    {feed === 'gmail' && view.olderGmail && (
                      <button
                        type="button"
                        disabled={busy || waiting || active}
                        onClick={() => submit({ action: 'olderGmail' })}
                      >
                        Import next 12 starred
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || (awaitingMessage && !job.enabled && !active)}
                      onClick={() =>
                        submit({
                          action: 'routine',
                          op: job.enabled || active ? 'pause' : 'enable',
                          job: feed,
                        })
                      }
                    >
                      {job.enabled
                        ? 'Pause'
                        : active
                          ? job.lease?.checking
                            ? 'Stop test'
                            : 'Stop import'
                          : 'Sync every ' + job.period + ' min'}
                    </button>
                    {feed !== 'gmail' && job.finished && (
                      <button
                        type="button"
                        disabled={busy || active}
                        onClick={() => submit({ action: 'replies', feed, enable: !job.repliesSince })}
                      >
                        {job.repliesSince ? 'Stop DM replies' : 'Enable DM replies and voice'}
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => choose(feed)}>
                      Disconnect
                    </button>
                  </>
                ) : (
                  form !== feed && (
                    <button type="button" className="outlined" disabled={busy} onClick={() => choose(feed)}>
                      Set up {names[feed]}
                    </button>
                  )
                )}
              </div>
            )}
            {view.paired &&
              form === feed &&
              (configured || staged ? (
                <div className="pairing">
                  <p>
                    {staged
                      ? 'Remove this pending Google sign-in and its saved desktop client?'
                      : 'Remove this local token and stop importing? Existing tasks stay. Revoke access at the provider separately.'}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (await submit({ action: 'disconnect', feed })) choose(undefined);
                    }}
                  >
                    {staged ? 'Remove client' : 'Remove token'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => choose(undefined)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <Settings feed={feed} busy={busy} submit={submit} close={() => choose(undefined)} />
              ))}
          </article>
        );
      })}
    </>
  );
}

function TelegramAlerts({ view, busy, submit }: { view: AgendaView; busy: boolean; submit: Submit }) {
  const { enabled, verified, latest } = view.alerts;
  return (
    <div className="pairing">
      <strong>Private reminders</strong>
      <p>
        {verified
          ? 'Send only the number of reminders due to your verified bot chat, even with this tab closed. Alerts run separately from imports.'
          : 'Send a task to your bot, then choose Import now to enable reminders and recurring sync.'}
      </p>
      {latest && (
        <p>
          Last alert · {new Date(latest.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST ·{' '}
          {latest.receipt
            ? 'Telegram confirmed message ' + latest.receipt
            : 'Unconfirmed. Check the chat before taking action. Raisha won’t resend this alert.'}
        </p>
      )}
      {verified && (
        <button
          type="button"
          className="outlined"
          disabled={busy}
          onClick={() => submit({ action: 'alerts', enable: !enabled })}
        >
          {enabled ? 'Turn off alerts' : 'Send future due counts to Telegram'}
        </button>
      )}
    </div>
  );
}
