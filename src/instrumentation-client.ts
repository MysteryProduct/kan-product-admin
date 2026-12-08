import { installErrorReporter } from './lib/error-reporter';

// Runs in the browser before the app starts (Next instrumentation-client):
// script errors and unhandled rejections go to the server log (TASK-0400 R5).
installErrorReporter();
