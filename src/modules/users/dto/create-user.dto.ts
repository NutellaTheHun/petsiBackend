import { ApiProperty } from '@nestjs/swagger';
import { UserDto } from './user.dto';

/** `UserDto` for `POST`, where `password` is required. */
export class CreateUserDto extends UserDto {
    @ApiProperty({
        description: 'Write-only; hashed before it is stored. Never returned.',
        example: 'strongPassword1234',
    })
    readonly password: string;

    static readonly passwordRequired: boolean = true;
}
