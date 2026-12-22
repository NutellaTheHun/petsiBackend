import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entities';
import { isPassHashMatch } from '../utils/hash';
import { JwtPayload } from '../utils/jwt-payload';

@Injectable()
export class AuthService {
    constructor(
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        private readonly jwtService: JwtService,
        private readonly configSerivce: ConfigService,
    ) {}

    async signIn(
        username: string,
        rawPass: string,
    ): Promise<{ access_token: string; roles: string[] }> {
        // Usernames are globally unique, so the name alone finds the user.
        const user = await this.userRepo.findOne({
            where: { name: username },
            relations: { roles: true },
        });
        if (!user) {
            throw new UnauthorizedException('Invalid username or password');
        }

        if (!(await isPassHashMatch(rawPass, user.password))) {
            throw new UnauthorizedException('Invalid username or password');
        }

        const roleNames = (user.roles ?? []).map((role) => role.name);

        const payload: JwtPayload = {
            sub: user.id,
            username: user.name,
            roles: roleNames,
            isOwner: user.isOwner,
        };

        return {
            access_token: await this.jwtService.signAsync(payload, {
                expiresIn: '1hr',
            }),
            roles: roleNames,
        };
    }

    getJwtSecret(): string | undefined {
        return this.configSerivce.get<string>('JWT_SECRET');
    }
}
