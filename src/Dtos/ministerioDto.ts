import { IsNotEmpty, IsString } from "class-validator";


export default class contractModDto {
    @IsString()
    @IsNotEmpty()
    ministerio: string

}
