/** Terminal output as text: without its escape sequences and carriage returns. */
/* eslint-disable no-control-regex -- escape sequences are what this is about */
export const terminalText = (output: string) =>
	output
		.replace(/\x1b\]7717;[\s\S]*$/, '') // our end marker, and what we said after it
		.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '') // OSC: titles
		.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '') // CSI: colours, cursor movement
		.replace(/\x1b./g, '')
		.replace(/\r(?!\n)/g, '\n')
		.replace(/\r/g, '')
		.replace(/\n{3,}/g, '\n\n');
/* eslint-enable no-control-regex */
