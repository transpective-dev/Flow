import { fileURLToPath } from 'url';
import { dirname } from 'path';

/**
 * Robustly gets the directory name of the current module.
 * Works in both ESM (using import.meta.url) and CJS (using the global __dirname).
 * 
 * @param metaUrl - The import.meta.url from the calling module.
 * @returns The normalized path of the directory.
 */
export function getDirname(metaUrl: string | undefined): string {
    // 1. Try ESM method if metaUrl is provided
    if (metaUrl) {
        try {
            return dirname(fileURLToPath(metaUrl)).replace(/\\/g, '/');
        } catch (error) {
            // If URL conversion fails, fall through
        }
    }

    // 2. Try CJS method (using a check for the global __dirname)
    try {
        // @ts-ignore
        if (typeof __dirname !== 'undefined') {
            // @ts-ignore
            return __dirname.replace(/\\/g, '/');
        }
    } catch (error) {
        // Ignore errors
    }

    // 3. Last resort fallback
    return '.';
}