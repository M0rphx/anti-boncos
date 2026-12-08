import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice } from '../../components/ui';
import { useSync } from '../../store/sync';

export function LoginScreen() {
  const [mode, setMode] = useState<'masuk' | 'daftar'>('masuk');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const signing = mode === 'masuk';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Isi email yang valid.');
    if (password.length < (signing ? 1 : 8)) return setError(signing ? 'Isi password.' : 'Password minimal 8 karakter.');
    setBusy(true);
    const { signIn, signUp } = useSync.getState();
    const result = signing ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    if (!signing && 'needsConfirmation' in result && result.needsConfirmation) {
      setInfo('Akun dibuat. Buka link konfirmasi di email lu, lalu masuk.');
      setMode('masuk');
      setPassword('');
    }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-md grid-cols-1 content-center gap-4 px-4 py-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Anti-Boncos</h1>
        <p className="mt-1 text-sm text-muted">{signing ? 'Masuk supaya data lu tersimpan di cloud dan bisa dibuka dari perangkat lain.' : 'Buat akun untuk sinkronisasi antar perangkat.'}</p>
      </div>
      <Card>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Email">
            {(props) => <input {...props} className="control" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field label="Password" hint={signing ? undefined : 'Minimal 8 karakter.'}>
            {(props) => (
              <input {...props} className="control" type="password" autoComplete={signing ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          <div aria-live="polite">
            {error && <Notice tone="danger">{error}</Notice>}
            {info && <Notice tone="ok">{info}</Notice>}
          </div>
          <Button variant="primary" type="submit" className="w-full" disabled={busy}>
            {busy ? 'Memproses…' : signing ? 'Masuk' : 'Daftar'}
          </Button>
        </form>
        <div className="mt-4 flex flex-col gap-1 border-t border-line pt-3">
          <Button variant="ghost" onClick={() => { setMode(signing ? 'daftar' : 'masuk'); setError(''); setInfo(''); }}>
            {signing ? 'Belum punya akun? Daftar' : 'Sudah punya akun? Masuk'}
          </Button>
          <Button variant="ghost" onClick={() => useSync.getState().useLocalOnly(true)}>
            Pakai tanpa akun (data di browser ini saja)
          </Button>
        </div>
      </Card>
    </main>
  );
}
