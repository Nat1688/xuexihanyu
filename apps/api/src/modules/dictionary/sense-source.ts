import { Injectable } from '@nestjs/common';
import {
  type DictionarySenseMaterial,
  type DictionarySenseSelection,
  type DictionarySenseSource,
} from '../content/application/dictionary-sense-source';
import { DictionaryRepository } from './repository';

/** M3: dictionary-side adapter of the content port (learner-visible data only). */
@Injectable()
export class DictionarySenseSourceAdapter implements DictionarySenseSource {
  constructor(private readonly repository: DictionaryRepository) {}

  resolve(
    selections: readonly DictionarySenseSelection[],
  ): Promise<ReadonlyArray<DictionarySenseMaterial | null>> {
    return this.repository.senseMaterials(selections);
  }
}
