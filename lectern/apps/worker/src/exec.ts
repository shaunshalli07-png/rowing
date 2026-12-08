import { spawn } from "node:child_process";

export class CommandError extends Error {
  constructor(
    message: string,
    readonly timedOut: boolean,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "CommandError";
  }
}

type Options = { timeoutMs: number; cwd?: string; env?: NodeJS.ProcessEnv };

const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;

// Runs a command with a time limit. The child leads its own process group so
// that on timeout the whole tree is killed: LibreOffice starts helpers that
// would otherwise outlive it.
export function run(command: string, args: string[], options: Options): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let timedOut = false;

    const killTree = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, options.timeoutMs);

    const collect = (into: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_OUTPUT_BYTES) into.push(chunk);
    };
    child.stdout.on("data", collect(out));
    child.stderr.on("data", collect(err));

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new CommandError(`${command} could not start: ${error.message}`, false, ""));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      // Make sure nothing the command started is left behind.
      killTree();
      const stderr = Buffer.concat(err).toString("utf8");
      if (timedOut) {
        reject(
          new CommandError(`${command} timed out after ${options.timeoutMs} ms`, true, stderr),
        );
      } else if (code !== 0) {
        reject(new CommandError(`${command} exited with code ${code}`, false, stderr));
      } else {
        resolve(Buffer.concat(out).toString("utf8"));
      }
    });
  });
}
