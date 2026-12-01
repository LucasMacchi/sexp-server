import { Controller, Post, Body, Patch, Param, Get, UseGuards } from '@nestjs/common';
import { DataService } from './data.service';
import { userGuard } from 'src/user/userAuth.guard';
import types from '../jsons/types.json'
import ministerioDto from 'src/Dtos/ministerioDto';
import { HttpService } from '@nestjs/axios';
@Controller('data')
export class DataController {
    constructor(private dataService: DataService,private httpService:HttpService) {}
    
    @UseGuards(userGuard)
    @Get('tipos')
    async getTypes () {
        return types
    }
    @UseGuards(userGuard)
    @Get('services')
    async getServices () {
        return this.dataService.getterData('glpi_sexp_servicios_1')
    }
    @UseGuards(userGuard)
    @Get('empresas')
    async getEmpresas () {
        return this.dataService.getterData('glpi_sexp_empresa_1')
    }
    @UseGuards(userGuard)
    @Get('clientes')
    async getClientes () {
        return this.dataService.getterData('glpi_sexp_client')
    }
    @UseGuards(userGuard)
    @Get('estados')
    async getEstados () {
        return this.dataService.getterEstados()
    }
    @Get('redData')
    async getRedData (@Body() ministerioUrl: ministerioDto) {
        return this.dataService.redData(ministerioUrl.ministerio,this.httpService)
    }
    /*
    @UseGuards(userGuard)
    @Get('cotizacion/parametros')
    async getCotizacionParams () {
        return this.dataService.getCotizParams()
    }
    */
    @UseGuards(userGuard)
    @Post('service/:service')
    async createService (@Param('service') service: string) {
        return await this.dataService.addService(service)
    }
    @UseGuards(userGuard)
    @Post('empresa/:empresa')
    async createEmpresa (@Param('empresa') empresa: string) {
        return await this.dataService.addEmpresa(empresa)
    }
    @UseGuards(userGuard)
    @Post('estado/:estado')
    async createEstado (@Param('estado') estado: string){
        return await this.dataService.addState(estado)
    }
    @UseGuards(userGuard)
    @Post('cliente/:cliente/:publico')
    async createCliente (@Param('cliente') cliente: string, @Param('publico') publico: boolean) {
        return await this.dataService.addCliente(cliente, publico)
    }
}
