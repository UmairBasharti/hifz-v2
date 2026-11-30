import { TajweedClient, TajweedError } from '@quran-lab/tajweedformer';
import type { TajweedModel } from '@quran-lab/tajweedformer';

// An open Quran Lab client and its model; close both with closeModel when the command is done
export interface OpenedModel {
  client: TajweedClient;
  model: TajweedModel;
}

// A setup problem the developer can fix (missing key, missing file), shown without a stack trace
export class HarnessSetupError extends Error {}

const HARNESS_VERSION = '0.1.0';

// Creates the client from the .env credentials, downloads the model if needed, and opens it
export async function openModel(): Promise<OpenedModel> {
  const credentials = readCredentials();
  // SDK 4 has no analytics option (always on; passing one is refused), so test runs count in the portal's totals
  const client = await TajweedClient.create({
    key: credentials.key,
    appId: credentials.appId,
    appVersion: HARNESS_VERSION,
  });
  try {
    await downloadModelWithProgress(client);
    const model = await client.model();
    return { client, model };
  } catch (error) {
    await client.close();
    throw error;
  }
}

// Closes the model and then the client, so the SDK finishes its writes before the process exits
export async function closeModel(opened: OpenedModel): Promise<void> {
  await opened.model.close();
  await opened.client.close();
}

// Turns any failure into a message the developer can act on (a TajweedError carries its own fix)
export function describeFailure(error: unknown): string {
  if (error instanceof TajweedError) {
    return `Quran Lab SDK error "${error.code}": ${error.message}\nWhat to do: ${error.fix}\nDocs: ${error.docs}`;
  }
  if (error instanceof HarnessSetupError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }
  return String(error);
}

// Reads the desktop key and app id from the environment (loaded from tools/harness/.env), or explains how to set them
function readCredentials(): { key: string; appId: string } {
  const key = process.env.QURANLAB_DESKTOP_KEY ?? '';
  const appId = process.env.QURANLAB_APP_ID ?? '';
  const keyIsPlaceholder = key === '' || key.includes('paste_your');
  if (keyIsPlaceholder || appId === '') {
    throw new HarnessSetupError(
      'No Quran Lab desktop key yet. Copy tools/harness/.env.example to tools/harness/.env, then fill in\n' +
        'QURANLAB_DESKTOP_KEY and QURANLAB_APP_ID from sdk.quranlab.ai (see docs/PHASE0.md, step 1).',
    );
  }
  return { key, appId };
}

// Downloads and verifies the model ahead of opening it, printing progress every 10%; a no-op once it is cached
async function downloadModelWithProgress(client: TajweedClient): Promise<void> {
  let lastPrintedTenth = -1;
  const result = await client.prefetch({
    onProgress: (progress) => {
      const tenth = progress.bytesTotal > 0 ? Math.floor((progress.bytesDone / progress.bytesTotal) * 10) : 0;
      const megabytes = (progress.bytesTotal / 1_048_576).toFixed(1);
      if (tenth === 10 && lastPrintedTenth === -1) {
        console.log(`Model already downloaded (${megabytes} MB, cached on this machine)`);
        lastPrintedTenth = tenth;
      } else if (tenth > lastPrintedTenth) {
        lastPrintedTenth = tenth;
        console.log(`Downloading model: ${tenth * 10}% of ${megabytes} MB`);
      }
    },
  });
  if (!result.complete) {
    throw new HarnessSetupError('The model download did not complete. Check the connection and run the command again; it resumes.');
  }
}
