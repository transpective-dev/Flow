import * as vscode from 'vscode';

export class terminalManager {
    private _terminal: vscode.Terminal | undefined;

    private getTerminal() {
        if (!this._terminal) {
            this._terminal = vscode.window.createTerminal({
                name: 'Flow',
                env: {
                    FLOW_MODE: 'true'
                }
            });
        }
        return this._terminal;
    }

    public runCommand(command: string) {
        this.getTerminal()?.sendText(command);
    }

    public dispose() {
        this._terminal?.dispose(); // dispose when terminal is not in use
    }
}