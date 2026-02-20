import * as vscode from 'vscode';
import { terminalManager } from './terminal.js';
import metrics from './metrics.js';
import { FlowProvider } from './provider.js';
import { startIns } from './inspector/hub.js';



export function activate(context: vscode.ExtensionContext) {

	const root = vscode.workspace.workspaceFolders?.[0].uri.fsPath;

	console.log(root);

	
	const manager: terminalManager = new terminalManager();
	const provider = new FlowProvider(context.extensionUri);
	let abort: AbortController | null = null;

	//

	console.log('Congratulations, your extension "Flow" is now active!');

	// create status bar button
	const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);

	statusBarItem.text = `$(search)  Flow Inspect`;
	statusBarItem.tooltip = `Run Flow Code Inspection`;
	statusBarItem.command = 'flow.startInspection';

	statusBarItem.show();

	const terminal = vscode.commands.registerCommand('flow.terminal', () => {
		manager.runCommand('echo "Flow is starting..."');
	});

	const readInfo = vscode.commands.registerCommand('flow.readInfo', () => {

		// through provider to send msg to webview
		provider.sendMessage({
			type: 'metrics',
			payload: {
				cpu: metrics.getSystemInfo().cpu,
				ram: metrics.getSystemInfo().ram
			}
		});
	});

	const stopInspection = vscode.commands.registerCommand('flow.stopInspection', () => {
		if (abort) {
			abort.abort();
			abort = null;
		}
	});

	const startInspection = vscode.commands.registerCommand('flow.startInspection', async () => {

		if (root) {

			statusBarItem.text = `Inspecting...  $(sync~spin)`;
			statusBarItem.tooltip = `Flow is analyzing your project...\nClick to abort`;
			statusBarItem.command = 'flow.stopInspection';

			try {

				abort = new AbortController();

				const res = await startIns(root, abort.signal);

				if (res.success === true) {
					statusBarItem.text = `$(pass) Inspection Finished`;
					statusBarItem.tooltip = `Last inspection succeeded. Click to run again.`;

					vscode.window.showInformationMessage('Inspection finished successfully', 'Open Report');
				}

				if (res.success === 'abort') {
					statusBarItem.text = `$(error) Inspection Aborted`;
					statusBarItem.tooltip = `Inspection was aborted by user. Click to retry.`;

					vscode.window.showErrorMessage(`Inspection was aborted by user.`, 'Restart Inspection');
				}

				if (res.success === false) {
					statusBarItem.text = `$(error) Inspection Failed by (Code: ${res.code}).`;

					vscode.window.showErrorMessage(`Inspection failed by (Code: ${res.code}).`, 'Restart Inspection');
				}

			} catch (error) {
				statusBarItem.text = `$(error) Error`;
				statusBarItem.color = new vscode.ThemeColor('errorForeground');
				vscode.window.showErrorMessage(`Inspection error: ${error}`);
			} finally {
				abort = null;
				statusBarItem.command = 'flow.startInspection';
			}
		};

	});

	//

	const subscriptionList = [
		terminal,
		manager,
		readInfo,
		vscode.window.registerWebviewViewProvider('flow.view', provider),
		startInspection,
		stopInspection,
		statusBarItem
	];

	context.subscriptions.push(...subscriptionList);
}

export function deactivate() { }
