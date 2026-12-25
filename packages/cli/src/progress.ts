const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export interface Progress {
  /** Shows what evdnt is doing now, replacing the last text. */
  show(text: string): void;
  /** Runs `print` with the progress line out of the way. */
  around(print: () => void): void;
  stop(): void;
}

/**
 * One moving line with the seconds spent on the current step, on stderr so that piped output stays
 * clean. Without a terminal, such as in a log file, each step is printed once.
 */
export function createProgress(out: NodeJS.WriteStream = process.stderr): Progress {
  if (!out.isTTY) {
    return {
      show: (text) => void out.write(`… ${text}\n`),
      around: (print) => print(),
      stop: () => {},
    };
  }
  let text = '';
  let since = 0;
  let frame = 0;
  const clear = () => out.write('\r\x1b[2K');
  const draw = () => {
    if (!text) return;
    const seconds = Math.floor((Date.now() - since) / 1000);
    const line = `${FRAMES[frame++ % FRAMES.length]} ${text}${seconds > 1 ? ` ${seconds}s` : ''}`;
    // A line that wraps could not be cleared again.
    out.write(`\r\x1b[2K${line.slice(0, Math.max(10, (out.columns || 80) - 1))}`);
  };
  const timer = setInterval(draw, 120);
  timer.unref();
  return {
    show(next) {
      text = next;
      since = Date.now();
      draw();
    },
    around(print) {
      clear();
      print();
      draw();
    },
    stop() {
      clearInterval(timer);
      text = '';
      clear();
    },
  };
}
