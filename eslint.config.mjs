export default [
  {
    ignores: ["scripts/**/*.cjs"]
  },
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        process: "readonly",
        Buffer: "readonly",
        __dirname: "readonly",
        require: "readonly",
        module: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        URL: "readonly",
        console: "readonly"
      }
    },
    rules: {
      "no-unused-vars": ["warn", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_", "caughtErrors": "all", "caughtErrorsIgnorePattern": "^_" }],
      "no-undef": "error",
      "no-var": "error",
      "prefer-const": ["error", { "ignoreReadBeforeAssign": true }]
    }
  },
  {
    files: ["server.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        global: "readonly"
      }
    }
  },
  {
    files: [
      "agent/**/*.js",
      "scripts/inquisitor.js",
      "scripts/crypto_listener.js",
      "scripts/final_audit.js",
      "scripts/payout_calculator.js",
      "scripts/test_spot_pricing.js",
      "scripts/test_tg_bot_mock.js",
      "utils/security.js",
      "utils/net.js",
      "config/**/*.js",
      "services/pricing.js",
      "services/arbitrage.js",
      "services/payout.js",
      "services/signing.js",
      "services/vpn.js",
      "services/telegram.js",
      "services/nodes.js",
      "services/metrics.js",
      "services/priceAggregator.js",
      "services/providers/**/*.js",
      "services/ai.js",
      "services/jobs.js",
      "services/capacity.js",
      "services/vast.js",
      "services/db/index.js",
      "server/websocketServer.js",
      "server/grpc_bridge.js",
      "server/grpcServer.js",
      "server/staticServer.js",
      "server/arbitrage_bot.js",
      "server/price_aggregator.js",
      "server/httpServer.js",
      "server/ai_manager.js",
      "server/tg_bot.js",
      "server/tg_bot_logic.js",
      "server/vpn_controller.js",
      "server/db.js",
      "server/signer_service.js",
      "server/routers/**/*.js",
      "server/middleware/**/*.js"
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        fetch: "readonly",
        URL: "readonly",
        console: "readonly",
        process: "readonly",
        Buffer: "readonly"
      }
    }
  },
  {
    files: ["public/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        window: "readonly",
        document: "readonly",
        navigator: "readonly",
        location: "readonly"
      }
    },
    rules: {
      "no-undef": "off",
      "no-unused-vars": "off"
    }
  },
  {
    files: ["tests/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module"
    },
    rules: {
      "no-unused-vars": "off",
      "no-undef": "off"
    }
  },
  {
    files: ["scripts/**/*.cjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        process: "readonly",
        Buffer: "readonly",
        require: "readonly",
        module: "readonly"
      }
    },
    rules: {
      "no-undef": "off",
      "no-unused-vars": ["warn", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_" }]
    }
  }
];
