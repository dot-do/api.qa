// Bundled only by prepare.mjs into the isolated Test service.
// The provider receives one trusted, private binding. There is no public API.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers'
import { workerRecord } from './platform/worker.mjs'
import { openSettlement } from './platform/settlement.mjs'
import { openBuyer } from './sb/purchase/fulfill.mjs'
import policy from './grant-table.json' with { type: 'json' }

import { openShop, register } from './sb/purchase/batch/shop.mjs'
import programs from './sb/purchase/batch/programs.json' with { type: 'json' }
import { additions } from './sb/purchase/batch/extensions.mjs'
register(additions)

export class PurchaseTest extends DurableObject {
  boot = crypto.randomUUID()
  async invoke(cmd) {
    const record = workerRecord(this.ctx.storage)
    if (cmd.op === 'audit') {
      const entries = (kind) =>
        record
          .exec('SELECT body FROM purchase_log WHERE kind=? ORDER BY sequence', kind)
          .map((row) => JSON.parse(row.body))
      return {
        boot: this.boot,
        accepted: entries('accepted').length,
        settled: entries('settled'),
        deliveries: entries('delivery'),
        grants: record.exec('SELECT tenant,payment FROM grants ORDER BY tenant,payment'),
        attempts: entries('attempt').length,
        withdrawals: entries('revoked').length,
      }
    }
    if (cmd.op === 'job-start' || cmd.op === 'job') {
      const provision = cmd.op === 'job-start'
      const revision = this.env.REVISION
      const shop = openShop(
        { openSettlement, record, policy, provision, revision },
        programs,
        cmd.id,
        cmd.mode
      )
      if (provision) return { revision, category: shop.category, supported: !!shop.buy }
      const reply = shop.buy(cmd)
      if (cmd.stop === 'delivery' && reply.delivery) {
        await this.ctx.storage.sync()
        this.ctx.abort('Test restart before job reply')
      }
      return reply
    }
    const start = cmd.op === 'start'
    const buyer = openBuyer({ openSettlement, record, policy, provision: start })
    if (start) {
      buyer.publish(cmd.source)
      return { boot: this.boot, revision: this.env.REVISION }
    }
    if (cmd.op === 'revoke') {
      buyer.revoke()
      await this.ctx.storage.sync()
      this.ctx.abort('Test restart after revocation')
    }
    let reply
    try {
      reply = buyer.step(cmd)
    } catch (error) {
      if (
        ![
          'invalid purchase scope',
          'offer terms conflict',
          'purchase conflict',
          'matter not found',
          'grant revoked',
          'unknown item',
        ].includes(error.message)
      )
        throw Error('Test operation failed')
      return { refused: true }
    }
    if (cmd.stop === 'grant' || cmd.stop === 'delivery') {
      await this.ctx.storage.sync()
      this.ctx.abort('Test restart before reply')
    }
    return reply
  }
}

export default class TestOnly extends WorkerEntrypoint {
  fetch() {
    return new Response(null, { status: 404 })
  }
  async invoke(session, cmd) {
    if (typeof session !== 'string' || !/^[a-f0-9-]{36}$/.test(session)) throw Error('session')
    return this.env.PURCHASES.getByName(session).invoke(cmd)
  }
}
