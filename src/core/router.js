class CommandRouter {
  constructor() {
    this.handlers = new Map();
  }

  register(command, handler) {
    if (this.handlers.has(command)) {
      throw new Error(`Command handler already exists for ${command}`);
    }

    this.handlers.set(command, handler);
  }

  has(command) {
    return this.handlers.has(command);
  }

  async dispatch(command, context) {
    const handler = this.handlers.get(command);
    if (!handler) {
      return {
        ok: false,
        code: 'unknown_command',
        details: { command },
      };
    }

    return handler(context);
  }

  listCommands() {
    return [...this.handlers.keys()].sort();
  }
}

module.exports = {
  CommandRouter,
};
