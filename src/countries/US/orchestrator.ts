import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import { UsTaxDocumentCalculator } from './calculator.js';
import {
  UsTaxOperation,
  type UsTaxDocumentInput,
  type UsTaxDocumentOutcome,
} from './types.js';

export interface UsTaxProviderAdapter {
  readonly providerId: string;
  quote(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome>;
  commit(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome>;
  void(params: {
    readonly documentId: string;
    readonly idempotencyKey?: string;
    readonly originalSnapshot?: UsTaxDocumentOutcome;
  }): Promise<{ readonly status: 'VOIDED'; readonly documentId: string; readonly providerId: string }>;
  returnTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome>;
  adjustTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome>;
}

export class VersionedRateTableAdapter implements UsTaxProviderAdapter {
  readonly providerId = 'VERSIONED_RATE_TABLE';
  private readonly calculator = new UsTaxDocumentCalculator();

  async quote(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.calculator.calculateDocument({ ...input, operation: UsTaxOperation.QUOTE });
  }

  async commit(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.calculator.calculateDocument({ ...input, operation: UsTaxOperation.COMMIT });
  }

  async void(params: {
    readonly documentId: string;
    readonly idempotencyKey?: string;
    readonly originalSnapshot?: UsTaxDocumentOutcome;
  }): Promise<{ readonly status: 'VOIDED'; readonly documentId: string; readonly providerId: string }> {
    return {
      status: 'VOIDED',
      documentId: params.documentId,
      providerId: this.providerId,
    };
  }

  async returnTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.calculator.calculateDocument({
      ...input,
      operation: input.operation ?? UsTaxOperation.RETURN,
    });
  }

  async adjustTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.calculator.calculateDocument({ ...input, operation: UsTaxOperation.ADJUST });
  }
}

export class UsTaxOrchestrator {
  private readonly primaryAdapter: UsTaxProviderAdapter;
  private readonly fallbackAdapter?: UsTaxProviderAdapter;
  private readonly outagePolicy: 'FAIL_CLOSED' | 'APPROVED_CACHED_BUNDLE';

  constructor(options: {
    readonly primaryAdapter?: UsTaxProviderAdapter;
    readonly fallbackAdapter?: UsTaxProviderAdapter;
    readonly outagePolicy?: 'FAIL_CLOSED' | 'APPROVED_CACHED_BUNDLE';
  } = {}) {
    this.primaryAdapter = options.primaryAdapter ?? new VersionedRateTableAdapter();
    if (options.fallbackAdapter) {
      this.fallbackAdapter = options.fallbackAdapter;
    }
    this.outagePolicy = options.outagePolicy ?? 'FAIL_CLOSED';
  }

  private async executeWithPolicy(
    fn: (adapter: UsTaxProviderAdapter) => Promise<UsTaxDocumentOutcome>,
    input: UsTaxDocumentInput,
  ): Promise<UsTaxDocumentOutcome> {
    try {
      return await fn(this.primaryAdapter);
    } catch (err) {
      const effectiveOutagePolicy = input.scopePolicy?.outagePolicy ?? this.outagePolicy;
      const isOutageError =
        !(err instanceof TaxEngineError) ||
        (err.code !== TaxEngineErrorCode.INVALID_INPUT &&
          err.code !== TaxEngineErrorCode.INVALID_JURISDICTION &&
          err.code !== TaxEngineErrorCode.INVALID_CURRENCY &&
          err.code !== TaxEngineErrorCode.UNSUPPORTED_CASE &&
          err.code !== TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION);

      if (
        isOutageError &&
        effectiveOutagePolicy === 'APPROVED_CACHED_BUNDLE' &&
        this.fallbackAdapter &&
        input.rateBundle &&
        !input.rateBundle.isSample
      ) {
        return fn(this.fallbackAdapter);
      }
      throw err;
    }
  }

  quote(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.executeWithPolicy((a) => a.quote(input), input);
  }

  commit(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.executeWithPolicy((a) => a.commit(input), input);
  }

  void(params: {
    readonly documentId: string;
    readonly idempotencyKey?: string;
    readonly originalSnapshot?: UsTaxDocumentOutcome;
  }): Promise<{ readonly status: 'VOIDED'; readonly documentId: string; readonly providerId: string }> {
    return this.primaryAdapter.void(params);
  }

  returnTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.executeWithPolicy((a) => a.returnTax(input), input);
  }

  adjustTax(input: UsTaxDocumentInput): Promise<UsTaxDocumentOutcome> {
    return this.executeWithPolicy((a) => a.adjustTax(input), input);
  }
}
