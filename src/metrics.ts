import * as os from 'os';
import { performance } from 'perf_hooks';


const getSystemInfo = () => {
    const getCpu = os.cpus().length;
    const getRam = (os.totalmem() / (1024 ** 3)).toFixed(1);
    
    console.log(os.cpus);
    
    return {
        cpu: getCpu,
        ram: `${getRam}GB`
    };
};



export default {
    getSystemInfo,
}