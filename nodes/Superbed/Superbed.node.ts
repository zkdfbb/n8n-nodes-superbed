import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { randomUUID } from 'node:crypto';

const MAX_BYTES = 20 * 1024 * 1024;
const TYPES: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/gif': 'gif',
	'image/webp': 'webp',
	'image/avif': 'avif',
};

function matchesImageSignature(bytes: Buffer, mime: string): boolean {
	switch (mime) {
		case 'image/jpeg': return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
		case 'image/png': return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
		case 'image/gif': return bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'));
		case 'image/webp': return bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
		case 'image/avif': return bytes.length >= 16 && bytes.subarray(4, 8).toString('ascii') === 'ftyp' && ['avif', 'avis'].includes(bytes.subarray(8, 12).toString('ascii'));
		default: return false;
	}
}

function uploadedImage(value: unknown): { id: string; url: string } | undefined {
	if (typeof value !== 'object' || value === null) return;
	const data = value as Record<string, unknown>;
	if (data.success !== true || data.total !== 1 || data.succeed !== 1 || data.failed !== 0 ||
		!Array.isArray(data.files) || data.files.length !== 1) return;
	const file = data.files[0] as Record<string, unknown> | null;
	if (!file || typeof file.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(file.id) ||
		typeof file.url !== 'string') return;
	try {
		const url = new URL(file.url);
		if (url.protocol !== 'https:' || url.username || url.password || url.hash) return;
		return { id: file.id, url: url.href };
	} catch {
		return;
	}
}

export class Superbed implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Superbed',
		name: 'superbed',
		icon: { light: 'file:superbed.svg', dark: 'file:superbed.dark.svg' },
		// Binary input is unavailable in AI tool execution.
		usableAsTool: undefined,
		group: ['output'],
		version: 1,
		subtitle: 'Upload an image',
		description: 'Upload image data to Superbed and return a public HTTPS image URL',
		defaults: { name: 'Superbed' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'superbedApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Image', value: 'image' }],
				default: 'image',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Upload', value: 'upload', action: 'Upload an image', description: 'Upload image data and receive a public URL' }],
				default: 'upload',
			},
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				required: true,
				description: 'Name of the binary property containing the image to upload. The uploaded image is publicly accessible.',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const results: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			let message = 'Superbed upload failed. Check the API key, plan limits, or network.';
			try {
				if (this.getNodeParameter('resource', i) !== 'image' || this.getNodeParameter('operation', i) !== 'upload') {
					message = 'Unsupported Superbed operation';
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				const property = this.getNodeParameter('binaryPropertyName', i) as string;
				message = 'No image binary data found in the selected input field';
				const binary = this.helpers.assertBinaryData(i, property);
				const extension = Object.prototype.hasOwnProperty.call(TYPES, binary.mimeType) ? TYPES[binary.mimeType] : undefined;
				if (!extension) {
					message = 'Supported image types: JPEG, PNG, GIF, WebP, and AVIF';
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				const bytes = await this.helpers.getBinaryDataBuffer(i, property);
				if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
					message = 'Image must contain between 1 byte and 20 MiB';
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				if (!matchesImageSignature(bytes, binary.mimeType)) {
					message = 'Image content does not match its declared media type';
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				const boundary = 'superbed-' + randomUUID();
				const filename = 'image.' + extension;
				const body = Buffer.concat([
					Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="files"; filename="' + filename +
						'"\r\nContent-Type: ' + binary.mimeType + '\r\n\r\n'),
					bytes,
					Buffer.from('\r\n--' + boundary + '--\r\n'),
				]);
				message = 'Superbed upload failed. Check the API key, plan limits, or network.';
				const response: unknown = await this.helpers.httpRequestWithAuthentication.call(this, 'superbedApi', {
					url: 'https://api.superbed.cc/api/v1/upload/',
					method: 'POST',
					headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, Accept: 'application/json' },
					body,
					json: true,
					disableFollowRedirect: true,
					sendCredentialsOnCrossOriginRedirect: false,
					timeout: 60_000,
					maxResponseBodyBytes: 1024 * 1024,
				});
				const image = uploadedImage(response);
				if (!image) {
					message = 'Superbed did not confirm a successful upload. Check the account quota and response.';
					throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
				}
				results.push({ json: image, pairedItem: { item: i } });
			} catch {
				if (this.continueOnFail()) {
					results.push({ json: { error: message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
			}
		}
		return [results];
	}
}
