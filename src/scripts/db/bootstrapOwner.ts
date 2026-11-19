import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../app.module';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { UserService } from '../../modules/users/services/user.service';
import { bootstrapOwner } from '../../modules/users/utils/bootstrap-owner';

/**
 * Creates or promotes a user to owner. Safe to re-run.
 *
 *   npm run bootstrapOwner -- --username <name> [--password <pw>]
 *
 * `--password` is needed only when the user doesn't exist yet.
 */
function parseArgs(argv: string[]): Record<string, string> {
    const args: Record<string, string> = {};
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (token.startsWith('--')) {
            args[token.slice(2)] = argv[i + 1];
            i++;
        }
    }
    return args;
}

function requireArg(args: Record<string, string>, key: string): string {
    const value = args[key];
    if (!value) {
        throw new Error(`Missing required --${key} argument.`);
    }
    return value;
}

async function runBootstrapOwner() {
    const args = parseArgs(process.argv.slice(2));
    const username = requireArg(args, 'username');

    const app = await NestFactory.createApplicationContext(AppModule);
    try {
        const { user, outcome } = await bootstrapOwner(
            app.get(UserService),
            app.get(RequestContextService),
            { username, password: args.password },
        );

        console.log(`Owner "${user.name}" (id=${user.id}): ${outcome}.`);
    } finally {
        await app.close();
    }
}
runBootstrapOwner().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
