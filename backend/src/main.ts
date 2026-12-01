import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap/configure-app';
import {
  createSwaggerBasicAuthMiddleware,
  resolveSwaggerPolicy,
} from './bootstrap/swagger-auth';
import { resolveCorsOrigins } from './config/cors';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  configureApp(app);

  app.set('trust proxy', configService.get<boolean | number | string>('security.trustProxy') ?? false);

  // Enable CORS only for the configured admin and mobile web origins.
  const environment = configService.get<string>('environment') || 'development';
  const configuredOrigins = resolveCorsOrigins(
    process.env.CORS_ORIGINS,
    environment,
  );
  app.enableCors({
    origin: configuredOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: false,
  });

  // Setup Swagger OpenAPI interactive documentation. Phase E (WS5): in
  // production the docs need an explicit opt-in AND Basic-auth
  // credentials (SWAGGER_USERNAME/SWAGGER_PASSWORD); an opt-in without
  // credentials fails closed. See bootstrap/swagger-auth.ts.
  const swaggerPolicy = resolveSwaggerPolicy(environment);
  const swaggerEnabled = swaggerPolicy.enabled;
  if (swaggerPolicy.reason) {
    logger.warn(swaggerPolicy.reason);
  }
  if (swaggerEnabled && swaggerPolicy.requiresAuth) {
    app.use(
      ['/api/docs', '/api/docs-json', '/api/docs-yaml'],
      createSwaggerBasicAuthMiddleware(
        process.env.SWAGGER_USERNAME as string,
        process.env.SWAGGER_PASSWORD as string,
      ),
    );
  }
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Shiftly Enterprise API')
      .setDescription(
        'Shiftly Backend REST Services: 4-Tier RBAC, 6-Layer Anti-Spoofing Attendance, Saudi Labor Law Leaves, and GOSI Payroll.',
      )
      .setVersion('1.0.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          name: 'Authorization',
          description: 'Enter JWT bearer token',
          in: 'header',
        },
        'bearer',
      )
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document, {
      customSiteTitle: 'Shiftly API Documentation',
    });
  }

  const port = configService.get<number>('port') || 4000;
  await app.listen(port, '0.0.0.0');
  logger.log(`🚀 Mac-HR Backend running at http://0.0.0.0:${port}/api (and http://localhost:${port}/api)`);
  if (swaggerEnabled) {
    logger.log(`📖 Swagger OpenAPI docs available at http://localhost:${port}/api/docs`);
  }
}

bootstrap();
