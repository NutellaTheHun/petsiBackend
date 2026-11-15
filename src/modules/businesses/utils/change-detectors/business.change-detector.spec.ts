import { Business } from '../../entities/business.entity';
import { businessToUpdateDto } from '../entity-transformers/business.dto.transformer';
import { BusinessChangeDetector } from './business.change-detector';

describe('BusinessChangeDetector', () => {
    const detector = new BusinessChangeDetector();

    const baseEntity = (): Business =>
        ({ id: 1, name: 'Petsi Pies' }) as Business;

    it('returns empty patch when dto matches entity', () => {
        const entity = baseEntity();
        const dto = businessToUpdateDto(entity);
        const result = detector.detect(entity, dto);
        expect(result.hasChanges).toBe(false);
        expect(result.patch).toEqual({});
    });

    it('detects a name change', () => {
        const entity = baseEntity();
        const dto = businessToUpdateDto(entity, { name: 'Cake Shop' });
        const result = detector.detect(entity, dto);
        expect(result.hasChanges).toBe(true);
        expect(result.patch).toEqual({ name: 'Cake Shop' });
    });
});
