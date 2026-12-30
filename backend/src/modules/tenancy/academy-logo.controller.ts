import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { UuidParamSchema } from '@academy/shared';
import { TenancyService } from './tenancy.service';

/** Academy logos for <img> tags: public, because such a request carries no academy; the address is a random id. */
@Controller('academy-logos')
export class AcademyLogoController {
  constructor(@Inject(TenancyService) private readonly tenancyService: TenancyService) {}

  @Get(':id')
  async getLogo(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const logo = await this.tenancyService.getLogoImage(UuidParamSchema.parse(id));
    // A changed logo gets a new address, so this one never changes.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type(logo.contentType).send(Buffer.from(logo.data));
  }
}
