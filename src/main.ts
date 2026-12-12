// The New Relic agent has to load before anything else.
if (process.env.NEW_RELIC_LICENSE_KEY) {
  try {
    require('newrelic');
  } catch (e) {
    console.warn('[main] newrelic agent not loaded:', (e as Error).message);
  }
}

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { WINSTON_MODULE_NEST_PROVIDER, WinstonModule } from 'nest-winston';
import { AppModule } from './app.module';
import { winstonConfig } from './shared/logging/winston.config';
import { CORRELATION_HEADER } from './shared/logging/correlation-id';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: WinstonModule.createLogger(winstonConfig),
  });

  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swagger = new DocumentBuilder()
    .setTitle('Auto Repair Shop API')
    .setDescription(
      'REST API for an auto repair shop: customers, vehicles, parts, services and service orders. ' +
        'JWT authentication (admin by e-mail and password, customers by national ID through a Lambda). ' +
        'A correlation ID travels with every request in the `' +
        CORRELATION_HEADER +
        '` header.',
    )
    .setVersion('2.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swagger);
  SwaggerModule.setup('docs', app, document);

  const port = Number(process.env.PORT) || 3000;
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`Auto Repair Shop API listening on http://0.0.0.0:${port}`);
}

bootstrap();
