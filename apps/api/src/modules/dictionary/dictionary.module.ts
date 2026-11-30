import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { DictionaryController } from './controller';
import { DictionaryRepository } from './repository';
import { DictionaryRateLimiter, DictionaryService } from './service';
import { DICTIONARY_SENSE_SOURCE } from '../content/application/dictionary-sense-source';
import { DictionarySenseSourceAdapter } from './sense-source';

@Module({
  imports: [IdentityModule],
  controllers: [DictionaryController],
  providers: [
    DictionaryRepository,
    DictionaryService,
    DictionaryRateLimiter,
    // M3: content-authoring port (learner-visible senses only).
    DictionarySenseSourceAdapter,
    { provide: DICTIONARY_SENSE_SOURCE, useExisting: DictionarySenseSourceAdapter },
  ],
  exports: [DICTIONARY_SENSE_SOURCE],
})
export class DictionaryModule {}
