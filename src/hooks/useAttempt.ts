import { useEffect, useRef, useState } from 'react';
import { closePasskeyPrompt } from '@/lib/passkey';

/** Gets a question from the API, then the device's answer to it. */
export type AskDevice = <Q, A>(question: () => Promise<Q>, answer: (question: Q) => Promise<A>) => Promise<A>;

/**
 * One request at a time. While the device is being asked for a passkey nothing has been sent, so
 * `leave` may drop the attempt; its late answer or error is then ignored.
 */
export function useAttempt() {
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const busy = useRef(false);
  const turn = useRef(0);

  useEffect(() => {
    const current = turn;
    return () => {
      current.current += 1;
      closePasskeyPrompt();
    };
  }, []);

  const release = () => {
    busy.current = false;
    setPending(false);
    setAsking(false);
  };

  const leave = () => {
    turn.current += 1;
    closePasskeyPrompt();
    release();
  };

  /** True when the action ended well and was not left. An action answering 'stay' keeps the form shut. */
  const run = async (
    action: (ask: AskDevice) => Promise<'stay' | void>,
    onError: (error: unknown) => void,
  ): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    turn.current += 1;
    const mine = turn.current;
    const left = () => turn.current !== mine;
    setPending(true);
    const ask: AskDevice = async (question, answer) => {
      setAsking(true);
      const asked = await question();
      // Left while the question was on its way: the device's window must not open now.
      if (left()) throw new Error('left');
      const given = await answer(asked);
      if (left()) throw new Error('left');
      setAsking(false);
      return given;
    };
    try {
      const outcome = await action(ask);
      if (left()) return false;
      if (outcome !== 'stay') release();
      return true;
    } catch (error) {
      if (left()) return false;
      release();
      onError(error);
      return false;
    }
  };

  return { pending, asking, run, leave };
}
