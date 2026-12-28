import { existsSync, mkdirSync, readFileSync } from 'fs';
import { basename, extname, join } from 'path';
import { rename, unlink } from 'fs/promises';
import { EnvironmentConfig } from './config.js';
import { scopedLogger } from './logHelper.js';
import { loudnorm, probeDuration } from '../utils/ffmpeg.js';
import type { Readable } from 'stream';
import { v4 as uuidv4 } from 'uuid';

const logger = scopedLogger('FILE_SYSTEM');

class FileHelper {
    public readonly rootDir: string = EnvironmentConfig.ROOT_DIR || join(import.meta.dirname, '/../../../');
    private readonly baseDir: string = join(this.rootDir, 'server', 'shared');
    public readonly soundFolder: string = join(this.baseDir, 'sounds');
    public readonly certFolder: string = join(this.baseDir, 'cert');
    private readonly workFolder: string = join(this.soundFolder, 'work');

    constructor() {
        this.checkAndCreateFolderSystem();
    }


    private checkAndCreateFolderSystem() {
        for (const folder of [this.baseDir, this.soundFolder, this.workFolder]) {
            this.checkAndCreateFolder(folder);
        }
    }

    private checkAndCreateFolder(folder: string): void {
        if (!existsSync(folder)) {
            mkdirSync(folder);
        }
    }

    public existsFile(path: string): boolean {
        return existsSync(path);
    }

    public async deleteFile(path: string): Promise<boolean> {
        let deleted = false;
        if (this.existsFile(path)) {
            try {
                await unlink(path);
                deleted = true;
            } catch (e) {
                logger.error(e as Error, { path });
            }
        }

        return deleted;
    }

    public async deleteFiles(fileArray: { [fieldname: string]: Express.Multer.File[]; } | Express.Multer.File[]): Promise<boolean> {
        let status = true;
        const files: Express.Multer.File[] = this.getFiles(fileArray);

        for (const file of files) {
            const stat = await this.deleteFile(file.path);
            status &&= stat;
        }
        return status;
    }

    public getFiles(fileArray: { [fieldname: string]: Express.Multer.File[]; } | Express.Multer.File[]): Express.Multer.File[] {
        if (fileArray instanceof Array) {
            return fileArray as Express.Multer.File[];
        }

        return Object.entries(fileArray).map(([, file]) => file).flat();
    }

    public getFileName(filePath: string): string {
        return basename(filePath, extname(filePath));
    }

    public readFile(filePath: string): Buffer {
        return readFileSync(filePath);
    }

    public async normalizeFiles(files: Express.Multer.File[]): Promise<void> {
        for (const file of files) {
            await this.normalizeFile(file);
        }
    }

    public async normalizeFile(file: Express.Multer.File): Promise<boolean> {
        const newFileName = this.getFileName(file.filename) + '.mp3';
        const tempPath = join(this.workFolder, newFileName);
        const newPath = join(file.destination, newFileName);
        try {
            await loudnorm(file.path, tempPath);
            // move first, so the upload is never deleted without a replacement
            await rename(tempPath, newPath);
            if (file.path !== newPath) {
                await this.deleteFile(file.path);
            }
            file.path = newPath;
            return true;
        } catch (e) {
            logger.error(e as Error, 'Normalize files');
            await this.deleteFile(tempPath);
            return false;
        }
    }

    public async normalizeStreamAndSave(file: Readable, path: string): Promise<boolean> {
        try {
            await loudnorm(file, path);
            return true;
        } catch (e) {
            logger.error(e as Error, 'Normalize files');
            await this.deleteFile(path);
            return false;
        }
    }

    public generateSoundPath(fileName: string): string {
        return join(this.soundFolder, fileName);
    }

    public generateUniqueFileName(fileName: string): string {
        return `${uuidv4()}${extname(fileName)}`;
    }

    public async getFileDuration(filePath: string): Promise<number> {
        return probeDuration(filePath);
    }
}

export const fileHelper = new FileHelper();
