import { Body, Controller, Inject, Post, Req } from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "./common/api-response";
import {
  SHIPGUARD_STORE,
  ShipGuardStore
} from "./persistence/shipguard-store.port";

interface UpsertUserBody {
  provider: string;
  provider_user_id: string;
  email: string;
  name?: string;
  avatar_url?: string;
}

@Controller()
export class UsersController {
  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  @Post("/api/v1/users/upsert")
  async upsertUser(
    @Body() body: UpsertUserBody,
    @Req() request: Request
  ): Promise<unknown> {
    const user = await this.store.upsertUser({
      provider: body.provider,
      providerUserId: body.provider_user_id,
      email: body.email,
      name: body.name ?? null,
      avatarUrl: body.avatar_url ?? null
    });

    const organizations = await this.store.listOrganizations();
    for (const org of organizations) {
      const existing = await this.store.getOrganizationMember(org.id, user.id);
      if (!existing) {
        await this.store.addOrganizationMember({
          organizationId: org.id,
          userId: user.id,
          role: "viewer"
        });
      }
    }

    return apiOk(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar_url: user.avatarUrl,
        provider: user.provider,
        provider_user_id: user.providerUserId
      },
      request
    );
  }
}
