import { useState } from 'react';
import { Cloud, Mail, MessagesSquare, Send, Hash, KeyRound } from 'lucide-react';
import { feeds, names, type Feed, type AgendaView } from './agenda-types.ts';

type Submit = (action: object) => Promise<boolean>;
export function Unlock({ submit, busy }: { submit: Submit; busy: boolean }) {
  return (
    <form
      className="pairing"
      onSubmit={(e) => {
        e.preventDefault();
        void submit({ action: 'pair', key: new FormData(e.currentTarget).get('key') });
      }}
    >
      <strong>
        <KeyRound /> Pair this browser
      </strong>
      <p>
        Enter the key from the private <code>pair</code> file in your Raisha vault. Once paired, your agenda
        always requires this key to unlock. Each session lasts 24 hours or until the service restarts.
      </p>
      <input
        type="password"
        name="key"
        required
        aria-label="Local pairing key"
        placeholder="Local pairing key"
        autoComplete="off"
      />
      <button type="submit" className="primary" disabled={busy}>
        Unlock
      </button>
    </form>
  );
}
const guides = {
  gmail:
    'Save the subjects of up to 12 recent starred messages. Google grants access to metadata across your mailbox. Raisha skips bodies and attachments.',
  telegram:
    'Read text sent by you to a dedicated bot. Polling consumes the bot’s update queue, including skipped updates. Use a bot with no webhook or other reader.',
  discord:
    'Collect your last 50 messages from a one-to-one bot conversation. Group and server channels are rejected.',
  slack:
    'Start with the latest 15 messages in your bot conversation. Later syncs catch up 15 at a time. It needs im:read and im:history.',
};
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
        const config = Object.fromEntries(new FormData(e.currentTarget));
        if (feed === 'telegram') config.channel = config.owner;
        if (await submit({ action: 'connect', feed, config })) close();
      }}
    >
      {google ? (
        <>
          <p>Enable the Gmail API for a Google desktop OAuth client. Sign in using the address below.</p>
          <label>
            Gmail address
            <input name="email" type="email" required />
          </label>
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
        <>
          <label>
            {ownerLabel}
            <input name="owner" required autoComplete="off" />
          </label>
          {feed !== 'telegram' && (
            <label>
              Direct message channel ID
              <input name="channel" autoComplete="off" required />
            </label>
          )}
          <label>
            Bot token
            <input type="password" name="token" required autoComplete="off" />
          </label>
        </>
      )}
      <p>
        Secrets stay in your local vault. Imported titles remain in your agenda when you disconnect.
        Recurring imports start only when you enable them.
      </p>
      <div className="routine-actions">
        <button className="primary" type="submit" disabled={busy}>
          {google ? 'Continue with Google' : 'Save connection'}
        </button>
        <button type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
export function InboxSources({ view, submit, busy }: { view: AgendaView; submit: Submit; busy: boolean }) {
  const [form, choose] = useState<Feed>();
  return (
    <>
      <p>
        Turn your starred mail and private messages into local tasks. Incoming text cannot run commands,
        start a model or send a reply.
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
        const active = !!job.lease && job.lease.until > Date.now();
        const waiting = !!job.retryAt && job.retryAt > Date.now();
        const awaitingMessage = feed === 'telegram' && !view.alerts.verified;
        const Icon = { gmail: Mail, discord: MessagesSquare, telegram: Send, slack: Hash }[feed];
        return (
          <article key={feed} className="day-routine">
            <div className="routine-header">
              <strong>
                <Icon />
                {names[feed]}
              </strong>
              <small>
                {configured
                  ? job.error
                    ? 'Needs attention'
                    : job.finished
                      ? 'Last sync ' +
                        new Date(job.finished).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
                        ' IST'
                      : 'Saved · unverified'
                  : 'Not connected'}
              </small>
            </div>
            <p>{guides[feed]}</p>
            {configured && job.result && <p>Last import · {job.result}</p>}
            {active && (
              <p role="status">
                {job.lease?.cancelled ? 'Stopping import…' : 'Importing in the background…'}
              </p>
            )}
            {waiting && !job.enabled && (
              <p>
                Retry available{' '}
                {new Date(job.retryAt!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
              </p>
            )}
            {job.error && (
              <p role="status" className="routine-error">
                {job.error}{' '}
                {job.enabled &&
                  !active &&
                  job.next > Date.now() &&
                  'Retry scheduled for ' +
                    new Date(job.next).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
                    ' IST.'}
              </p>
            )}
            {configured && feed === 'telegram' && view.paired && (
              <TelegramAlerts view={view} busy={busy} submit={submit} />
            )}
            {view.paired && (
              <div className="routine-actions">
                {configured ? (
                  <>
                    <button
                      type="button"
                      className="outlined"
                      disabled={busy || waiting || active}
                      onClick={() => submit({ action: 'sync', feed })}
                    >
                      Import now
                    </button>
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
                      {job.enabled ? 'Pause' : active ? 'Stop import' : 'Sync every ' + job.period + ' min'}
                    </button>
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
              (configured ? (
                <div className="pairing">
                  <p>
                    Remove this local token and stop importing? Existing tasks stay. Revoke access at the
                    provider separately.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (await submit({ action: 'disconnect', feed })) choose(undefined);
                    }}
                  >
                    Remove token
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
          : 'Send a task to the bot, then import it to verify your private chat.'}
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
