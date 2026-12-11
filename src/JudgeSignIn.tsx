import { useState } from 'react';
import { signIn, signOut, useJudge } from './auth';

/** Shown only when the server has Cognito sign-in switched on. */
export function JudgeSignIn() {
  const { cfg, user } = useJudge();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('judge');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (!cfg.required) return null;
  if (user) return <span className="judge">Signed in as {user} · <button className="link" onClick={signOut}>Sign out</button></span>;
  if (!open) return <button className="judge" onClick={() => setOpen(true)}>Judge sign-in</button>;
  return (
    <form className="judge" onSubmit={async (e) => {
      e.preventDefault(); setErr(null);
      try { await signIn(cfg, name, pw); setOpen(false); setPw(''); } catch (x) { setErr((x as Error).message); }
    }}>
      <input aria-label="Username" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" />
      <input aria-label="Password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" placeholder="Password from the submission notes" />
      <button type="submit">Sign in</button>
      {err && <span className="rule-note">{err}</span>}
    </form>
  );
}
