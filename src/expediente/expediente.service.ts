import { Injectable } from '@nestjs/common';
import expedienteDto from 'src/Dtos/expedienteDto';
import modexpDto from 'src/Dtos/modexpDto';
import clientReturner from 'src/utils/clientReturner';
import * as https from 'https';
import { firstValueFrom } from 'rxjs';
import { HttpService } from '@nestjs/axios';
import { decode } from 'node_modules/html-entities/dist/commonjs';
import * as iconv from 'iconv-lite';
import extraer from 'src/utils/extraerEdu';
import * as cheerio from 'cheerio';
import updaterGral from 'src/Dtos/updaterGral';

@Injectable()
export class ExpedienteService {

    /** Modifica una propiedad del expediente, registra la auditoría y gestiona el flujo al pasar a "Facturado pagado". */
    async editExpediente (id: number, data: modexpDto) {
        const conn = clientReturner()
        await conn.connect()
        let isFacturado = false
        if(data.prop === "estado_id") {
            const sqlGetEst = `SELECT e.estado_id FROM public.glpi_sexp_expediente e  WHERE e.exp_id = ${id};`
            const newConcepto = (await conn.query(`SELECT concepto FROM public.glpi_sexp_estado_1 WHERE estado_id = ${data.value};`)).rows[0]["concepto"]
            const prev_estado:number = (await conn.query(sqlGetEst)).rows[0]["estado_id"]
            if(newConcepto === 'Facturado pagado') {
                isFacturado = true
            }
            const lastLog = `SELECT MAX(fecha) FROM public.glpi_sexp_estados_log WHERE exp_id = $1`
            const fecha:string = (await conn.query(lastLog,[id])).rows[0]["max"]
            const sqlLogEstado = `INSERT INTO public.glpi_sexp_estados_log(fecha, prev, post, exp_id,fecha_prev) VALUES (NOW(), $1, $2, $3, $4);`
            await conn.query(sqlLogEstado, [prev_estado, data.value, id, fecha])

        }
        if(data.prop !== "seguimiento") {
            const log = `INSERT INTO public.glpi_sexp_expediente_log(exp_id, col, des,user_id,prev) VALUES ($1, $2, $3, $4,(SELECT ${data.prop} FROM public.glpi_sexp_expediente WHERE exp_id = ${id}));`
            const importeLog = 'SELECT importe_2,importe FROM public.glpi_sexp_expediente WHERE exp_id = $1;'
           if(isFacturado) {
                const prevImporte = await (await conn.query(importeLog,[id])).rows[0]
                console.log(prevImporte)
                const prev = prevImporte["importe_2"]
                const actual = prevImporte["importe"]
                const logCobrado = `INSERT INTO public.glpi_sexp_expediente_log(exp_id, col, des,user_id,prev) VALUES ($1, $2, $3, $4, $5);`
                await conn.query(logCobrado,[id,"importe_2",actual,data.userId,prev])
            }
            const sql = isFacturado ? `UPDATE public.glpi_sexp_expediente SET ${data.prop}=$1,importe_2 = importe, last_mod=NOW(), ocultado = true, fecha_ult_mod=NOW()  WHERE exp_id = $2;` : 
            `UPDATE public.glpi_sexp_expediente SET ${data.prop}=$1, last_mod=NOW(), fecha_ult_mod=NOW()  WHERE exp_id = $2;`
            data.prop !== "api1" && data.prop !== "api2" ? await conn.query(log,[id,data.prop,data.value,data.userId]) : null
            await conn.query(sql,[data.value,id])
        }
        else {
            const log = `INSERT INTO public.glpi_sexp_expediente_log(exp_id, col, des,user_id) VALUES ($1, $2, $3, $4);`
            await conn.query(log,[id,data.prop.toUpperCase(),data.value,data.userId])
        }

        await conn.end()
        return `Expediente actualizado.`
    }

    /** Retorna los expedientes activos calculando los días de inactividad, con opción de filtrar solo seguidos. */
    async getExpedientes (track:boolean) {
        let sql = `
            SELECT *,
                CASE
                    WHEN (SELECT EXTRACT(DAY FROM NOW() - MAX(el.fecha)) FROM public.glpi_sexp_estados_log el WHERE el.exp_id =  e.exp_id) IS NOT null THEN (SELECT EXTRACT(DAY FROM NOW() - MAX(el.fecha)) FROM public.glpi_sexp_estados_log el WHERE el.exp_id =  e.exp_id)
                    ELSE EXTRACT(DAY FROM NOW() - e.fecha_presentacion)
                END as dias_diff
            FROM public.glpi_sexp_expediente e
            WHERE e.deleted = false ORDER BY e.fecha_presentacion DESC;`
        if(track) {
            sql = `SELECT * FROM public.glpi_sexp_expediente WHERE deleted = false AND track = true ORDER BY fecha_presentacion DESC;`
        }
        const conn = clientReturner()
        await conn.connect()
        const exps = (await conn.query(sql)).rows
        await conn.end()
        return exps
    }

    /** Marca un expediente como eliminado (borrado lógico) y registra la acción en el log. */
    async deleteExpediente (id: number,user: number) {
        const sql = 'UPDATE public.glpi_sexp_expediente SET deleted = true WHERE exp_id = $1;'
        const log = `INSERT INTO public.glpi_sexp_expediente_log(exp_id, col, des,user_id) VALUES ($1, $2, $3, $4);`
        const conn = clientReturner()
        await conn.connect()
        await conn.query(sql,[id])
        await conn.query(log,[id,"Eliminado","Expediente eliminado",user])
        await conn.end()
        return `Expediente eliminado.`
    }

    /** Inserta un nuevo expediente y genera sus registros iniciales en los logs de auditoría y estados. */
    async createExpediente (exp: expedienteDto){
        const sql = `INSERT INTO public.glpi_sexp_expediente
        (service_id, user_id, numero_exp, concepto, periodo, 
        fecha_presentacion, fecha_ult_mod, nro_factura, 
        empresa_id, estado_id, importe, descripcion, tipo, ocultado,importe_2,client_id)
        VALUES(${exp.servicio_id},${exp.user_id} , '${exp.numero_exp}', 
        '${exp.concepto}', '${exp.periodo}', '${exp.fecha_presentacion}', 
        '${exp.fecha_presentacion}', '${exp.nro_factura}', ${exp.empresa_id},
         ${exp.estado_id}, ${exp.importe}, '${exp.descripcion}'
         , '${exp.tipo}', ${exp.ocultado}, 0, ${exp.client_id}) RETURNING exp_id;`
        
        const conn = clientReturner()
        await conn.connect()
        const result = (await conn.query(sql)).rows[0]["exp_id"]
        const log = `INSERT INTO public.glpi_sexp_expediente_log(exp_id, col, des,user_id,prev) VALUES ($1, $2, $3, $4, $5);`
        const logEst = `INSERT INTO public.glpi_sexp_estados_log(fecha, prev, post, exp_id,fecha_prev) VALUES (NOW(), $1, $2, $3, $4);`
        await conn.query(log,[result,"CREADO","Expediente creado",exp.user_id,null])
        await conn.query(logEst,[null,exp.estado_id,result,'NOW()'])
        await conn.end()
    }

    /** Retorna el detalle completo de un expediente con su historial y actualiza su fecha de última visualización. */
    async getUniqExpediente (id: number) {
        const sql = `SELECT * FROM public.glpi_sexp_expediente WHERE exp_id = ${id};`
        const sqlHis = `SELECT l.*,u.first_name,u.last_name FROM public.glpi_sexp_expediente_log l 
        JOIN public.glpi_sexp_users u ON u.user_id = l.user_id WHERE l.exp_id = $1 ORDER BY l.log_id DESC;`
        const conn = clientReturner()
        await conn.connect()
        const exps = (await conn.query(sql)).rows[0]
        exps.historial = (await conn.query(sqlHis,[id])).rows
        const sqlLastSaw = `UPDATE public.glpi_sexp_expediente SET last_saw=NOW() WHERE exp_id = ${id};`
        await conn.query(sqlLastSaw)
        await conn.end()
        return exps
    }

    /** Obtiene los últimos 100 movimientos de auditoría registrados globalmente para todos los expedientes. */
    async getLastHistorial () {
        const sql = `SELECT l.*,e.numero_exp,e.concepto,u.first_name,u.last_name FROM public.glpi_sexp_expediente_log l 
        JOIN public.glpi_sexp_expediente e ON e.exp_id = l.exp_id
        JOIN public.glpi_sexp_users u ON u.user_id = l.user_id 
        ORDER BY l.log_id DESC LIMIT 100;`
        const conn = clientReturner()
        await conn.connect()
        const exps = (await conn.query(sql)).rows
        await conn.end()
        return exps
    }

    /** Busca un expediente activo por su número oficial y retorna su ID. */
    async getByNro (nro: string) {
        const sql = `SELECT exp_id FROM public.glpi_sexp_expediente WHERE numero_exp = '${nro}' AND deleted = false;`
        const conn = clientReturner()
        await conn.connect()
        const exps = (await conn.query(sql)).rows[0]
        console.log(exps)
        await conn.end()
        return exps
    }

    /** Consulta la ubicación actual del expediente en el servicio web del Ministerio de Salud de Corrientes. */
    async getMinSaludApi (nro: string,httpService:HttpService) {
        const e = nro.slice(0,3)
        const n = nro.slice(3,8)
        const f = nro.slice(8)
        const httpsAgent = new https.Agent({
            rejectUnauthorized: false,
        });
        const url = `https://saludcorrientes.gob.ar/w/wp-content/themes/salud/js/request.php?e=${e}&n=${n}&f=${f}&format=jsonp`
        const {data} = await firstValueFrom(httpService.get(url,{httpsAgent}))
        return decode(data["contenido"]["ubicacion"])
    }

    /** Extrae mediante web scraping y expresiones regulares los datos del expediente en el Ministerio de Educación de Corrientes. */
    async getMinEduApi (nro: string,httpService:HttpService) {
        const repartic = nro.slice(0,3)
        const otros = nro.slice(3,8)
        const anio = nro.slice(8)
        const httpsAgent = new https.Agent({
            rejectUnauthorized: false,
        });
        const form = new URLSearchParams()
        form.append("tr","E")
        form.append("repartic",repartic)
        form.append("otros",otros)
        form.append("anio",anio)
        form.append('asunto', '');
        form.append('ver', 'true');
        form.append('aa', '');
        const url = "https://expgob.mec.gob.ar/lup_mod/ubicar_expedWeb.asp"
        const {data} = await firstValueFrom(httpService.post(url,form.toString(),{
            headers:{'Content-Type': 'application/x-www-form-urlencoded'},
            responseType: 'arraybuffer',
            httpsAgent
        }))
        const html = iconv.decode(Buffer.from(data), 'iso-8859-1');
        const $ = cheerio.load(html);
        const textoCompleto = $('body').text();
        if(textoCompleto.length < 10) return "Error al traer datos del ministerio."
        const parsed = {
            data: {
                numero: extraer(/Nro:\s*([^\n\r]+)/,textoCompleto),
                iniciador: extraer(/Iniciador:\s*([^\n\r]+)/,textoCompleto),
                extracto: extraer(/Extracto:\s*([^\n\r]+)/,textoCompleto),
                oficina: extraer(/Oficina:\s*(.*?)(?=\.\s*Repartición:|$)/,textoCompleto),
                reparticion: extraer(/Repartición:\s*([^\n\r]+)/,textoCompleto),
                desde: extraer(/Desde:\s*([^\n\r]+)/,textoCompleto),
            }
        }
        let response = "Error al traer datos del ministerio."
        if(parsed.data.numero && parsed.data.iniciador && parsed.data.extracto && parsed.data.oficina && parsed.data.reparticion && parsed.data.desde) {
            response = `NUMERO: ${parsed.data.numero} - EXTRACTO: ${parsed.data.extracto} - OFICINA: ${parsed.data.oficina} - REPARTICION: ${parsed.data.reparticion} - DESDE: ${parsed.data.desde}`
        }
        return response
    }

    /** Consulta mediante web scraping los últimos movimientos de un expediente en el portal de Consulta de Trámites del Chaco. */
    async getMinChacoAPI (nro: string,httpService:HttpService) {
        interface MovimientoTramite {
            fecha: string;
            hora: string;
            origen: string;
            situacionDestino: string;
        }
        const dividedNro = nro.split("-")
        const jurisdiccionid = dividedNro[0];
        const anio = dividedNro[1];
        const numero = dividedNro[2];
        const tipotramite = dividedNro[3];
        const url = "https://consultatramites.chaco.gob.ar/"
        const params = new URLSearchParams({
            'form[jurisdiccionid]': jurisdiccionid,
            'form[anio]': anio,
            'form[numero]': numero,
            'form[tipotramite]':tipotramite,
            'form[save]': '',
        });
        
        const httpsAgent = new https.Agent({
            rejectUnauthorized: false,
        });
        const {data} = await firstValueFrom(httpService.post(url,params.toString(),{
            headers:{'Content-Type': 'application/x-www-form-urlencoded'},
            httpsAgent
        }))

        const $ = cheerio.load(data);
        const movimientos: MovimientoTramite[] = [];
        $('#no-more-tables tbody tr').each((_, row) => {
            const celdas = $(row)
                .find('td')
                .map((_, td) => $(td).text().trim())
                .get();

            if (celdas.length >= 4) {
                movimientos.push({
                fecha: celdas[0],
                hora: celdas[1],
                origen: celdas[2],
                situacionDestino: celdas[3],
                });
            }
        });
        let movs:string[] = []
        movimientos.forEach((m,i) => {
            if(i === 0) movs.push(`${m.fecha} ${m.hora} - ${m.origen} - ${m.situacionDestino}`) 
            if(i < 5 && i > 0) movs.push(`${m.fecha} ${m.hora} - ${m.origen} - ${m.situacionDestino}`)
        });
        console.log(movs)
        return movs
    }

    /** Consulta la información del expediente en la API de la Contaduría General de la Provincia de Corrientes. */
    async getContaduriaGralApi (nro: string,httpService:HttpService) {
        const httpsAgent = new https.Agent({
            rejectUnauthorized: false,
        });
        const url = `https://nportal.cgpc.gob.ar/documentos/apiweb/Consultas-Web/consulta?expediente=%27${nro}%27`
        const {data} = await firstValueFrom(httpService.get(url,{httpsAgent}))
        return data
    }

    /** Retorna los números de expedientes activos aptos para ser sincronizados de forma masiva. */
    async getAllExpedientesForUpdate () {
        interface IExpedienteUpd {
            numero_exp: string
        }
        const sql = `SELECT numero_exp FROM public.glpi_sexp_expediente WHERE ocultado = false AND deleted = false AND numero_exp NOT LIKE '%-%' AND numero_exp NOT LIKE '%N/A%' ORDER BY exp_id ASC;`
        const conn = clientReturner()
        await conn.connect()
        const exps:IExpedienteUpd[] = (await conn.query(sql)).rows
        await conn.end()
        return exps.map(e => e.numero_exp)
    }

    /** Sincroniza y actualiza en lote los datos externos (api1, api2 y diff) de los expedientes. */
    async massiveUpdate (httpService:HttpService,gral: updaterGral[]) {
        interface IExpRes {
            exp_id:number,
            numero_exp: string,
            api1: string,
            api2: string
        }
        const allExp = `SELECT exp_id,numero_exp,api1,api2 FROM public.glpi_sexp_expediente WHERE ocultado = false AND deleted = false AND numero_exp NOT LIKE '%N/A%' ORDER BY exp_id ASC;`
        const updaterAPI1 = "UPDATE public.glpi_sexp_expediente SET api1=$2, diff=$3 WHERE exp_id = $1;"
        const updaterAPI2 = "UPDATE public.glpi_sexp_expediente SET api2=$2, diff=$3 WHERE exp_id = $1;"
        const conn = clientReturner()
        await conn.connect()
        const expedientes:IExpRes[] = (await conn.query(allExp)).rows
        const dateNow = new Date().toISOString().split("T")[0]
        let changes:string[] = []
        for(const ex of expedientes) {
            if(ex && ex.numero_exp.length > 4) {
                let wasMod = false
                try {
                    if(ex.numero_exp.includes("-")) {
                        const res = await this.getMinChacoAPI(ex.numero_exp,httpService)
                        if(res[0] !== ex.api2) {
                            wasMod = true
                            await conn.query(updaterAPI2,[ex.exp_id,res[0],wasMod])
                            changes.push(ex.numero_exp+" ACTUALIZADO API 2 - "+dateNow)
                        }
                        else {
                            await conn.query(updaterAPI2,[ex.exp_id,res[0],wasMod])
                            changes.push(ex.numero_exp+" NO ACTUALIZADO API 2 - "+dateNow)
                        }
                    }
                    else {
                        const general = gral.find(g => g.numero_exp === ex.numero_exp)?.gral
                        if(general){
                            if(general !== ex.api1) {
                                wasMod = true
                                await conn.query(updaterAPI1,[ex.exp_id,general,wasMod])
                                changes.push(ex.numero_exp+" ACTUALIZADO API 1 - "+dateNow)
                            }
                            else {
                                await conn.query(updaterAPI1,[ex.exp_id,general,wasMod])
                                changes.push(ex.numero_exp+" NO ACTUALIZADO API 1 - "+dateNow)
                            }
                        }
                        if(ex.numero_exp.slice(0,3) === "310") {
                            const res = await this.getMinSaludApi(ex.numero_exp,httpService)
                            if(res !== ex.api2) {
                                wasMod = true
                                await conn.query(updaterAPI2,[ex.exp_id,res,wasMod])
                                changes.push(ex.numero_exp+" ACTUALIZADO API 2 - "+dateNow)
                            }
                            else {
                                await conn.query(updaterAPI2,[ex.exp_id,res,wasMod])
                                changes.push(ex.numero_exp+" NO ACTUALIZADO API 2 - "+dateNow)
                            }
                        }
                        if(ex.numero_exp.slice(0,3) === "320") {
                            const res = await this.getMinEduApi(ex.numero_exp,httpService)
                            if(res !== ex.api2) {
                                wasMod = true
                                await conn.query(updaterAPI2,[ex.exp_id,res,wasMod])
                                changes.push(ex.numero_exp+" ACTUALIZADO API 2 - "+dateNow)
                            }
                            else {
                                await conn.query(updaterAPI2,[ex.exp_id,res,wasMod])
                                changes.push(ex.numero_exp+" NO ACTUALIZADO API 2 - "+dateNow)
                            }                        
                        }
                    }

                } catch (error) {
                    changes.push(ex.numero_exp+"ERROR NO ACTUALIZADO - "+dateNow)
                    console.log(error)
                }

            }
        }
        await conn.end()
        return changes
    }
}
