import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { briefing } from '../functions/briefing/resource';
import { collectSignals } from '../functions/collect-signals/resource';

/**
 * Rooms, owner sign-offs and drills. Real-time subscriptions on these models
 * are what make an owner's "I'm in" tap appear on every screen within a second.
 * Guests (no sign-up) can read, and can sign off in the shared demo team.
 */
const schema = a
  .schema({
    Room: a
      .model({
        team: a.string().required(),
        release: a.string().required(),
        verdict: a.enum(['GO', 'HOLD', 'CANT_TELL']),
        signalsJson: a.json(),
        briefing: a.string(),
        briefingKey: a.string(),
        bookedSlot: a.datetime(),
        signoffs: a.hasMany('Signoff', 'roomId'),
        drills: a.hasMany('Drill', 'roomId'),
      })
      .authorization((allow) => [allow.guest().to(['read']), allow.authenticated()]),

    Signoff: a
      .model({
        roomId: a.id().required(),
        room: a.belongsTo('Room', 'roomId'),
        ownerId: a.string().required(),
        ownerName: a.string(),
        status: a.enum(['IN', 'CONCERN', 'WAITING']),
        note: a.string(),
      })
      .authorization((allow) => [allow.guest().to(['read', 'create', 'update']), allow.authenticated()]),

    Drill: a
      .model({
        roomId: a.id().required(),
        room: a.belongsTo('Room', 'roomId'),
        fault: a.enum(['REFUNDS_ERRORS', 'SLOW_CHECKOUT', 'BAD_CONFIG']),
        status: a.enum(['QUEUED', 'RUNNING', 'DONE', 'REPLAY']),
        linksJson: a.json(),
        fixPrUrl: a.url(),
        reportJson: a.json(),
      })
      .authorization((allow) => [allow.guest().to(['read']), allow.authenticated()]),

    /** AI calls per day, for the spend cap. Not readable by guests. */
    Usage: a
      .model({ day: a.string().required(), aiCalls: a.integer() })
      .identifier(['day'])
      .authorization((allow) => [allow.authenticated().to(['read'])]),

    getBriefing: a
      .query()
      .arguments({ roomId: a.id().required() })
      .returns(a.string())
      .handler(a.handler.function(briefing))
      .authorization((allow) => [allow.guest(), allow.authenticated()]),
  })
  .authorization((allow) => [allow.resource(collectSignals), allow.resource(briefing)]);

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: 'identityPool' },
});
