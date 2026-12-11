import { onRequestGet as __api_admin_incidents_js_onRequestGet } from "C:\\Users\\Mustakim\\Downloads\\lurnix-status\\functions\\api\\admin\\incidents.js"
import { onRequestPost as __api_admin_incidents_js_onRequestPost } from "C:\\Users\\Mustakim\\Downloads\\lurnix-status\\functions\\api\\admin\\incidents.js"
import { onRequestGet as __api_incidents_js_onRequestGet } from "C:\\Users\\Mustakim\\Downloads\\lurnix-status\\functions\\api\\incidents.js"
import { onRequestGet as __api_status_js_onRequestGet } from "C:\\Users\\Mustakim\\Downloads\\lurnix-status\\functions\\api\\status.js"
import { onRequest as __api_admin__middleware_js_onRequest } from "C:\\Users\\Mustakim\\Downloads\\lurnix-status\\functions\\api\\admin\\_middleware.js"

export const routes = [
    {
      routePath: "/api/admin/incidents",
      mountPath: "/api/admin",
      method: "GET",
      middlewares: [],
      modules: [__api_admin_incidents_js_onRequestGet],
    },
  {
      routePath: "/api/admin/incidents",
      mountPath: "/api/admin",
      method: "POST",
      middlewares: [],
      modules: [__api_admin_incidents_js_onRequestPost],
    },
  {
      routePath: "/api/incidents",
      mountPath: "/api",
      method: "GET",
      middlewares: [],
      modules: [__api_incidents_js_onRequestGet],
    },
  {
      routePath: "/api/status",
      mountPath: "/api",
      method: "GET",
      middlewares: [],
      modules: [__api_status_js_onRequestGet],
    },
  {
      routePath: "/api/admin",
      mountPath: "/api/admin",
      method: "",
      middlewares: [__api_admin__middleware_js_onRequest],
      modules: [],
    },
  ]