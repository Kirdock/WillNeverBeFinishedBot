import { spawn } from 'child_process';
import { finished, type Readable } from 'stream';

const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobePath = process.env.FFPROBE_PATH || 'ffprobe';

/** Runs a binary and resolves with its stdout. Rejects on spawn, input or exit errors. */
function run(command: string, args: string[], input?: Readable): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        let inputError: Error | undefined;

        child.stdout!.setEncoding('utf8').on('data', (chunk: string) => stdout += chunk);
        // keep only the tail, the actual error is at the end
        child.stderr!.setEncoding('utf8').on('data', (chunk: string) => stderr = (stderr + chunk).slice(-4096));

        let stopWatching: (() => void) | undefined;
        if (input) {
            // ffmpeg may close stdin early (e.g. invalid data); the exit code reports that
            child.stdin!.on('error', () => {});
            // a broken download must not end up as a truncated but "successful" file
            stopWatching = finished(input, { writable: false }, (error) => {
                if (error) {
                    inputError = error;
                    child.kill('SIGKILL');
                }
            });
            input.pipe(child.stdin!);
        }

        const cleanUp = () => {
            stopWatching?.();
            input?.destroy();
        };

        child.on('error', (error) => {
            cleanUp();
            reject(error);
        });
        child.on('close', (code, signal) => {
            cleanUp();
            if (code === 0 && !inputError) {
                resolve(stdout);
            } else {
                reject(inputError ?? new Error(`${command} failed (${signal ?? `code ${code}`}): ${stderr.trim()}`));
            }
        });
    });
}

export async function loudnorm(input: string | Readable, outputPath: string): Promise<void> {
    const isPath = typeof input === 'string';
    await run(
        ffmpegPath,
        ['-hide_banner', '-loglevel', 'error', '-y', '-i', isPath ? input : 'pipe:0', '-filter:a', 'loudnorm', outputPath],
        isPath ? undefined : input
    );
}

export async function probeDuration(filePath: string): Promise<number> {
    const output = await run(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath]);
    const duration = Number.parseFloat(output);
    if (!Number.isFinite(duration)) {
        throw new Error(`No duration found for ${filePath}`);
    }
    return duration;
}
