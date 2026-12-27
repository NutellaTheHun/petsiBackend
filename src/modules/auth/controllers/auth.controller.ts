import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
    ApiOkResponse,
    ApiOperation,
    ApiTags,
    ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Public } from '../../../common/decorators/PublicLogin';
import { AuthResponseDto } from '../dto/auth-response.dto';
import { SignInDto } from '../dto/sign-in.dto';
import { AuthService } from '../services/auth.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    @ApiOperation({
        summary: 'Sign in and receive a JWT token and user roles.',
    })
    @ApiOkResponse({
        description: 'Sign in successful.',
        type: AuthResponseDto,
    })
    @ApiUnauthorizedResponse({ description: 'Invalid credentials.' })
    @HttpCode(HttpStatus.OK)
    @Post('login')
    @Public()
    async signIn(@Body() signInDto: SignInDto): Promise<AuthResponseDto> {
        const result = await this.authService.signIn(
            signInDto.username,
            signInDto.password,
        );

        return result;
    }
}
