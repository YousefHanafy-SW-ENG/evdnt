import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { setAccess } from '@/lib/access';
import { ApiError, logIn } from '@/lib/api';
import { usePageTitle } from '@/lib/use-page-title';
import { CenteredPage } from './centered-page';

export function LoginPage() {
  usePageTitle('Log in');
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [isShown, setIsShown] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState('');
  /** How long the server refuses any password. */
  const [lockedSeconds, setLockedSeconds] = useState(0);
  const isLocked = lockedSeconds > 0;

  useEffect(() => {
    if (lockedSeconds === 0) return;
    const timer = setTimeout(() => {
      setLockedSeconds(0);
      setMessage('');
    }, lockedSeconds * 1000);
    return () => clearTimeout(timer);
  }, [lockedSeconds]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSending || isLocked) return;
    if (password.trim() === '') {
      setMessage('Enter your password.');
      input.current?.focus();
      return;
    }
    setIsSending(true);
    try {
      await logIn(password);
      // Everything asked before the login got the answer "log in first".
      client.clear();
      setAccess({ state: 'open' });
    } catch (error) {
      setMessage((error as Error).message);
      if (error instanceof ApiError && error.code === 'wrong_password') setPassword('');
      if (error instanceof ApiError && error.code === 'too_many_tries') {
        setPassword('');
        setLockedSeconds(error.retryAfter ?? 60);
      }
      input.current?.focus();
    } finally {
      setIsSending(false);
    }
  };

  return (
    <CenteredPage
      title="Log in to evdnt"
      text="This work log is private. Enter the password you set when you put it online."
    >
      <form onSubmit={submit} noValidate>
        <label htmlFor="password" className="mb-2 block font-medium">
          Password
        </label>
        <div className="relative">
          <input
            ref={input}
            id="password"
            name="password"
            type={isShown ? 'text' : 'password'}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            value={password}
            disabled={isLocked}
            onChange={(event) => {
              setPassword(event.target.value);
              setMessage('');
            }}
            aria-invalid={message !== ''}
            aria-describedby="password-message"
            className="min-h-[50px] w-full rounded-[10px] border bg-card py-2.5 pr-[54px] pl-3.5 text-foreground aria-invalid:border-destructive"
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={isShown ? 'Hide password' : 'Show password'}
            onClick={() => setIsShown(!isShown)}
            className="absolute top-[3px] right-[3px]"
          >
            {isShown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
        <p id="password-message" role="alert" className="mt-2 mb-3.5 min-h-[26px] text-destructive">
          {message}
        </p>
        <Button
          type="submit"
          variant="default"
          disabled={isLocked || isSending}
          className="min-h-[50px] w-full text-base"
        >
          {isSending ? 'Logging in' : 'Log in'}
        </Button>
        <p className="mt-[18px] text-sm text-muted-foreground">You stay logged in on this device for 30 days.</p>
      </form>
    </CenteredPage>
  );
}
