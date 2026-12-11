import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';

// Week 1: auth (with guest access) and real-time data.
// Next: signal collectors, the rules function, the drill runner and keep-alive schedule.
defineBackend({ auth, data });
