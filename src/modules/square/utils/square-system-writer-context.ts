import { RequestContextService } from '../../request-context/RequestContextService';

/**
 * Runs `fn` as the Square system writer. Both order ingest and pending-line
 * conversion go through here so their contexts can't drift apart:
 * - the triggering user, or the `square_webhook` revision actor when there is
 *   none,
 * - `squareSystemWriter`, so it may write the Square-owned order fields and
 *   lines (`OrderValidator`).
 */
export function runAsSquareSystemWriter<T>(
    requestContext: RequestContextService,
    opts: { actorUserId: number | undefined },
    fn: () => Promise<T>,
): Promise<T> {
    return requestContext.runWithContext(
        {
            userId: opts.actorUserId,
            revisionActorType:
                opts.actorUserId == null ? 'square_webhook' : undefined,
            squareSystemWriter: true,
        },
        fn,
    );
}
