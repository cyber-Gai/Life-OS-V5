import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { protect, financial } from '../supabase/functions/_shared/organize';
import { organized } from './lib/organized';
import type { Item } from './lib/inbox';

export function Organize({
  text,
  ws,
  uid,
  space,
  accept,
}: {
  text: string;
  ws: string;
  uid: string;
  space: number;
  accept: (items: Item[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController>();
  const [error, say] = useState(''),
    [pending, wait] = useState(false),
    [sol, choose] = useState(false),
    [finance, permit] = useState(false),
    [checked, check] = useState(false);
  const warning = protect(text);
  useEffect(() => () => request.current?.abort(), []);
  function cancel() {
    request.current?.abort();
    request.current = undefined;
    wait(false);
    choose(false);
    permit(false);
    check(false);
    dialog.current?.close();
  }
  async function send() {
    if (!checked || warning || request.current || !text.trim() || (financial(text) && !finance)) return;
    const control = new AbortController();
    request.current = control;
    wait(true);
    say('');
    const timer = setTimeout(() => control.abort(), 25000);
    try {
      if (
        !navigator.onLine ||
        (await supabase.auth.getSession()).data.session?.user.id !== uid ||
        control.signal.aborted
      )
        throw Error();
      const { data, error } = await supabase.functions.invoke('gai', {
        signal: control.signal,
        body: {
          workspace: ws,
          rid: crypto.randomUUID(),
          message: text,
          organize: true,
          finance,
          ...(sol ? { sol: true } : {}),
        },
      });
      if (error || control.signal.aborted || request.current !== control) throw Error();
      const items = organized(data, text, finance);
      if (items.length > space) {
        say('Inbox full. Keep this text and clear space first.');
        return;
      }
      accept(items);
    } catch {
      if (request.current === control)
        say('Couldn’t safely organize this. Your text is here. Try Review lines locally.');
    } finally {
      clearTimeout(timer);
      if (request.current === control) cancel();
    }
  }
  return (
    <>
      <button
        className="link"
        disabled={!text.trim() || space < 1}
        onClick={() => {
          say('');
          dialog.current?.showModal();
        }}
      >
        Organize with AI
      </button>
      {error && <p role="alert">{error}</p>}
      <dialog ref={dialog} className="organizer" aria-labelledby="organize-title" onCancel={cancel}>
        <h3 id="organize-title">Review before sharing</h3>
        <p>
          OpenAI will receive only this text with sorting instructions. No inbox, memories, workspace names or
          journal entries are attached.
        </p>
        <blockquote>{text}</blockquote>
        {warning ? (
          <p role="alert">{warning}</p>
        ) : (
          <>
            <label>
              <input
                type="checkbox"
                disabled={pending}
                checked={checked}
                onChange={(e) => check(e.target.checked)}
              />{' '}
              I checked this text for private details and approve sharing it once.
            </label>
            {financial(text) && (
              <label>
                <input
                  type="checkbox"
                  disabled={pending}
                  checked={finance}
                  onChange={(e) => permit(e.target.checked)}
                />{' '}
                I also approve sharing any amounts or financial wording shown above.
              </label>
            )}
            <label>
              <input
                type="checkbox"
                disabled={pending}
                checked={sol}
                onChange={(e) => choose(e.target.checked)}
              />{' '}
              Use Sol once instead of Luna
            </label>
            <p>
              One paid request · Up to 8 suggestions. You choose where each goes. Canceling after send may
              still use budget.
            </p>
            <button
              className="primary"
              disabled={pending || !checked || (financial(text) && !finance)}
              onClick={send}
            >
              {pending ? 'Organizing…' : sol ? 'Send once to Sol' : 'Send once to Luna'}
            </button>
          </>
        )}
        <button className="link" onClick={cancel}>
          Cancel
        </button>
      </dialog>
    </>
  );
}
