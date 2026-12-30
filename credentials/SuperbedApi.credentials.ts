import type { ICredentialType, INodeProperties, IAuthenticateGeneric, ICredentialTestRequest } from 'n8n-workflow';

export class SuperbedApi implements ICredentialType {
	name = 'superbedApi';
	displayName = 'Superbed API';
	icon = { light: 'file:superbed.svg', dark: 'file:superbed.dark.svg' } as const;
	documentationUrl = 'https://www.superbed.cc/help';
	restrictToSupportedNodes = true as const;
	supportedNodes = ['n8n-nodes-superbed.superbed'];
	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'API key for your Superbed account with API access',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { 'X-API-Key': '={{$credentials.apiKey}}' } },
	};
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.superbed.cc',
			url: '/api/v1/entries/',
			method: 'GET',
			disableFollowRedirect: true,
			sendCredentialsOnCrossOriginRedirect: false,
			qs: { limit: 1, type: 'all' },
		},
	};
}
