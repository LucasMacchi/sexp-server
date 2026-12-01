import { Injectable } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import clientReturner from 'src/utils/clientReturner';
import { HttpService } from '@nestjs/axios';

@Injectable()
export class DataService {
    async getterData (table: string) {
        const conn = clientReturner()
        await conn.connect()

        const sql = `SELECT * FROM public.${table};`
        const result = (await conn.query(sql)).rows
        await conn.end()
        return result
    }
    async getterEstados () {
        const conn = clientReturner()
        await conn.connect()
        const sql = `SELECT * FROM public.glpi_sexp_estado_1 ORDER BY concepto ASC;`
        const result = (await conn.query(sql)).rows
        await conn.end()
        return result
    }
    /*
    async getCotizParams () {
        const conn = clientReturner()
        await conn.connect()

        const sql = `SELECT * FROM public.glpi_cotizador_params ORDER BY item ASC ;`
        const result = (await conn.query(sql)).rows
        await conn.end()
        return result
    }
    */
    async addService (service: string) {
        const conn = clientReturner()
        await conn.connect()
        const sql = `INSERT INTO public.glpi_sexp_servicios_1
                    (nombre)
                    VALUES('${service}');`
        await conn.query(sql)
        await conn.end()
        return "Servicio "+service+" creado."
    }
    async addEmpresa (empresa: string) {
        const conn = clientReturner()
        await conn.connect()
        const sql = `INSERT INTO public.glpi_sexp_empresa_1
                    (nombre)
                    VALUES('${empresa}');`
        await conn.query(sql)
        await conn.end()
        return "Empresa "+empresa+" creada."
    }
    async addState (estado: string) {
        const conn = clientReturner()
        await conn.connect()
        const sql = `INSERT INTO public.glpi_sexp_estado_1
                    (concepto)
                    VALUES('${estado}');`
        await conn.query(sql)
        await conn.end()
        return `Estado ${estado} creado.`
    }
    async addCliente (cliente: string,publico:boolean) {
        const conn = clientReturner()
        await conn.connect()
        const sql = `INSERT INTO public.glpi_sexp_cliente
                    (descripcion,publico)
                    VALUES('${cliente}', ${publico});`
        await conn.query(sql)
        await conn.end()
        return `Cliente ${cliente} creado.`
    }

    async redData (ministerioUrl: string, httpService: HttpService) {
        let ipPublica: string | null = null;

            try {
            const ipRes = await firstValueFrom(
                httpService.get<string>("https://api.ipify.org", {
                timeout: 5000,
                responseType: "text",
                }),
            );
            ipPublica = String(ipRes.data).trim();
            } catch (ipErr: any) {
            return {
                ipPublica: null,
                ipError: ipErr?.code || ipErr?.message || "Error obteniendo IP pública",
            };
            }

            try {
            const res = await firstValueFrom(
                httpService.get(ministerioUrl, {
                timeout: 10000,
                headers: {
                    "User-Agent": "Mozilla/5.0",
                    Accept: "*/*",
                },
                validateStatus: () => true,
                }),
            );

            const bodyPreview =
                typeof res.data === "string"
                ? res.data.slice(0, 400)
                : JSON.stringify(res.data).slice(0, 400);

            return {
                ipPublica,
                status: res.status,
                statusText: res.statusText,
                headers: res.headers,
                bodyPreview,
            };
            } catch (err: any) {
            return {
                ipPublica,
                errorName: err?.name,
                errorCode: err?.code,
                causeCode: err?.cause?.code,
                message: err?.message,
            };
        }
    }
}
