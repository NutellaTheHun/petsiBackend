import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppModule } from '../../app.module';
import { RequestContextService } from '../../modules/request-context/RequestContextService';
import { Role } from '../../modules/roles/entities/role.entity';
import { UserService } from '../../modules/users/services/user.service';
import { bootstrapAdmin } from '../../modules/users/utils/bootstrap-admin';

/**
 * Creates a user holding `admin`, or adds `admin` to an existing user. Safe
 * to re-run.
 *
 *   npm run bootstrapAdmin -- --username <name> [--password <pw>]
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

async function runBootstrapAdmin() {
    const args = parseArgs(process.argv.slice(2));
    const username = requireArg(args, 'username');

    const app = await NestFactory.createApplicationContext(AppModule);
    try {
        const { user, outcome } = await bootstrapAdmin(
            app.get(UserService),
            app.get<Repository<Role>>(getRepositoryToken(Role)),
            app.get(RequestContextService),
            { username, password: args.password },
        );

        console.log(`Admin "${user.name}" (id=${user.id}): ${outcome}.`);
    } finally {
        await app.close();
    }
}
runBootstrapAdmin().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
