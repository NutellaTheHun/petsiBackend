import { plainToInstance } from 'class-transformer';
import { UpdateBusinessDto } from '../../dto/update-business.dto';
import { Business } from '../../entities/business.entity';

export function businessToUpdateDto(
    business: Business,
    merge: Partial<UpdateBusinessDto> = {},
): UpdateBusinessDto {
    return plainToInstance(UpdateBusinessDto, {
        name: business.name,
        ...merge,
    });
}
