export interface GatewayRoute {
  port: number;
  service: string;
  path: string;
}

export declare function route(url: string): GatewayRoute;
