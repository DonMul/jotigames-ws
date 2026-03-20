const { createAck, createEvent } = require('./message');

function normalizeValue(value) {
	return String(value || '').trim();
}

function normalizeChannel(value) {
	const channel = normalizeValue(value);
	if (!channel) {
		return '';
	}
	if (!channel.startsWith('channel:')) {
		return '';
	}
	if (!/^[a-z0-9:_-]+$/i.test(channel)) {
		return '';
	}
	return channel;
}

function isChannelAllowedForPrincipal(channel, gameId, principalType, principalId) {
	const gameChannel = `channel:${gameId}`;
	const adminChannel = `channel:${gameId}:admin`;
	const teamChannel = `channel:${gameId}:${principalId}`;

	if (channel === gameChannel) {
		return true;
	}

	if (principalType === 'user' && channel === adminChannel) {
		return true;
	}

	if (principalType === 'team' && channel === teamChannel) {
		return true;
	}

	return false;
}

function deriveExplicitChannels(payload = {}) {
	const explicitChannels = Array.isArray(payload.channels) ? payload.channels : [];
	const normalizedExplicit = [];
	for (const candidate of explicitChannels) {
		const channel = normalizeChannel(candidate);
		if (channel) {
			normalizedExplicit.push(channel);
		}
	}
	return [...new Set(normalizedExplicit)];
}

async function verifyTokenAccessViaBackend(config, gameId, authToken) {
	const url = `${config.backendApiBaseUrl}${config.backendVerifyAccessPath}`;
	const controller = new AbortController();
	const timeoutMs = Math.max(500, Number(config.backendRequestTimeoutMs || 4000));
	const timeout = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'x-ws-super-admin-key': String(config.wsToBackendApiKey || ''),
			},
			body: JSON.stringify({
				game_id: gameId,
				auth_token: authToken,
			}),
			signal: controller.signal,
		});

		const payload = await response.json().catch(() => null);
		if (!response.ok || !payload || payload.has_access !== true) {
			return { ok: false, code: payload?.detail || 'auth_failed' };
		}

		return {
			ok: true,
			payload,
		};
	} catch {
		return { ok: false, code: 'backend_unreachable' };
	} finally {
		clearTimeout(timeout);
	}
}

function registerCommonCommands(router) {
	router.register('core.ping', async ({ incoming }) => ({
		ok: true,
		payload: createAck(incoming, 'core.ping', { status: 'ok' }),
	}));

	router.register('core.subscribe', async ({ incoming, connection, config, pubsub }) => {
		const channel = normalizeChannel(incoming.payload.channel);
		const gameId = normalizeValue(incoming.payload.gameId);
		const authToken = normalizeValue(incoming.payload.authToken);

		if (!gameId || !authToken || !channel) {
			return { ok: false, code: 'invalid_credentials' };
		}

		if (!config.wsToBackendApiKey) {
			return { ok: false, code: 'super_admin_key_missing' };
		}

		const verification = await verifyTokenAccessViaBackend(config, gameId, authToken);
		if (!verification.ok) {
			return { ok: false, code: verification.code };
		}

		const principalType = normalizeValue(verification.payload.principal_type);
		const principalId = normalizeValue(verification.payload.principal_id);
		const accessLevel = normalizeValue(verification.payload.access_level);
		const channelGame = normalizeChannel(verification.payload.channel_game);
		const channelTarget = normalizeChannel(verification.payload.channel_target);

		if (!principalType || !principalId || !channelGame || !channelTarget || !isChannelAllowedForPrincipal(channel, gameId, principalType, principalId)) {
			return { ok: false, code: 'invalid_backend_verify_payload' };
		}

		const currentPrincipalType = normalizeValue(connection.session.principalType);
		const currentPrincipalId = normalizeValue(connection.session.principalId);
		const currentGameId = normalizeValue(connection.session.gameId);
		if (
			(currentPrincipalType && currentPrincipalType !== principalType)
			|| (currentPrincipalId && currentPrincipalId !== principalId)
			|| (currentGameId && currentGameId !== gameId)
		) {
			pubsub.unsubscribeAll(connection);
		}

		connection.session.role = principalType === 'team' ? 'team' : 'admin';
		connection.session.principalType = principalType;
		connection.session.principalId = principalId;
		connection.session.accessLevel = accessLevel;
		connection.session.gameId = gameId;
		connection.session.teamId = principalType === 'team' ? principalId : null;

		pubsub.subscribe(channel, connection);

		return {
			ok: true,
			payload: createAck(incoming, 'core.subscribe', {
				gameId,
				principalType,
				principalId,
				accessLevel,
				channel,
				allowedChannels: [channelGame, channelTarget],
			}),
		};
	});

	router.register('core.unsubscribe', async ({ incoming, connection, pubsub }) => {
		const channel = normalizeChannel(incoming.payload.channel);
		if (!channel) {
			return { ok: false, code: 'invalid_channel' };
		}

		const gameId = normalizeValue(connection?.session?.gameId);
		const principalType = normalizeValue(connection?.session?.principalType);
		const principalId = normalizeValue(connection?.session?.principalId);
		if (!gameId || !principalType || !principalId || !isChannelAllowedForPrincipal(channel, gameId, principalType, principalId)) {
			return { ok: false, code: 'forbidden_channel' };
		}

		pubsub.unsubscribe(channel, connection);
		return {
			ok: true,
			payload: createAck(incoming, 'core.unsubscribe', { channel }),
		};
	});

	router.register('core.publish', async ({ incoming, config, pubsub }) => {
		const incomingRaw = incoming.raw && typeof incoming.raw === 'object' ? incoming.raw : {};
		const apiKey = normalizeValue(incomingRaw.apiKey);
		const configuredKey = normalizeValue(config.backendToWsApiKey);

		if (!configuredKey) {
			return { ok: true };
		}

		if (!apiKey || apiKey !== configuredKey) {
			return { ok: true };
		}

		const eventCommand = normalizeValue(incomingRaw.event);
		if (!eventCommand) {
			return { ok: false, code: 'invalid_event' };
		}

		const eventPayload = incomingRaw.payload && typeof incomingRaw.payload === 'object' && !Array.isArray(incomingRaw.payload)
			? incomingRaw.payload
			: {};

		const event = createEvent(eventCommand, eventPayload);
		const channels = deriveExplicitChannels(incomingRaw);
		let sent = 0;
		for (const channel of channels) {
			sent += pubsub.publish(channel, event);
		}

		return {
			ok: true,
			payload: createAck(incoming, 'core.publish', {
				event: eventCommand,
				sent,
				channels,
			}),
		};
	});
}

module.exports = {
	registerCommonCommands,
};
