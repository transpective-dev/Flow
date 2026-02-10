import * as vscode from 'vscode';
import { terminalManager } from './terminal.js';
import metrics from './metrics.js';
import { FlowProvider } from './provider.js';
import { startIns } from './inspector/hub.js';



export function activate(context: vscode.ExtensionContext) {

	const root = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
	const manager: terminalManager = new terminalManager();
	const provider = new FlowProvider(context.extensionUri);

	//

	console.log('Congratulations, your extension "Flow" is now active!');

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

	const startInspection = vscode.commands.registerCommand('flow.startInspection', async () => {

		if (root) {
			vscode.window.showInformationMessage('Inspection started... (Check Debug Console for details)');

			try {
				const res = await startIns(root);

				if (res.success) {
					vscode.window.showInformationMessage('Inspection finished successfully');
				} else {
					vscode.window.showErrorMessage(`Inspection failed with exit code ${res.code}`);
				}
			} catch (error) {
				vscode.window.showErrorMessage(`Inspection error: ${error}`);
			}
		};

	});

	//

	const subscriptionList = [
		terminal,
		manager,
		readInfo,
		vscode.window.registerWebviewViewProvider('flow.view', provider),
		startInspection
	];

	context.subscriptions.push(...subscriptionList);
}

export function deactivate() { }
