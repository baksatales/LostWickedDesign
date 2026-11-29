import { Router, type IRouter } from "express";
import healthRouter from "./health";
import catalogRouter from "./catalog";
import workflowsRouter from "./workflows";
import siteRouter from "./site";
import operationsRouter from "./operations";
import editorialAssistRouter from "./editorial-assist";
import sampleAccountsRouter from "./sample-accounts";
import salesRouter from "./sales";
import beaChatRouter from "./bea-chat";
import payoutsRouter from "./payouts";
import adminSalesRouter from "./admin-sales";
import trackRouter from "./track";
import contactRouter from "./contact";
import makerOrdersRouter from "./maker-orders";
import makerProductsRouter from "./maker-products";
import adminMakersRouter from "./admin-makers";

const router: IRouter = Router();

router.use(healthRouter);
router.use(catalogRouter);
router.use(workflowsRouter);
router.use(siteRouter);
router.use(operationsRouter);
router.use(editorialAssistRouter);
router.use(sampleAccountsRouter);
router.use(salesRouter);
router.use(beaChatRouter);
router.use(payoutsRouter);
router.use(adminSalesRouter);
router.use(trackRouter);
router.use(contactRouter);
router.use(adminMakersRouter);
router.use(makerOrdersRouter);
router.use(makerProductsRouter);

export default router;
