import axiosInstance from '@/lib/axios';
import { 
    Supplier,
    SupplierUpdate,
    SupplierWithPayment, 
    ApiSupplierResponse, 
} from '@/types/supplier';
import { VatType } from '@/lib/vat';

export interface CreateSupplierDto {
    supplier_name: string;
    supplier_contact: string;
    supplier_address: string;
    supplier_phone: string;
    tax_id: string;
    vat_type?: VatType;
    payments: {
        account_name: string;
        account_number: string;
        account_branch: string;
        bank_name: string;
    }[];
}

export interface UpdateSupplierDto {
    supplier_id: string;
    supplier_name: string;
    supplier_contact: string;
    supplier_address: string;
    supplier_phone: string;
    tax_id: string;
    vat_type?: VatType;
    payments: {
        payment_id: string;
        account_name: string;
        account_number: string;
        account_branch: string;
        bank_name: string;
    }[];
}

export default class SupplierModel {
    /**
     * Get all suppliers with pagination and search
     */
    getSuppliers = async (
        page: number = 1,
        limit: number = 10,
        search?: string,
        sortField?: 'supplier_name' | 'supplier_contact' | 'supplier_phone' | 'tax_id' | null,
        sortOrder?: 'ASC' | 'DESC',
    ): Promise<ApiSupplierResponse> => {
        try {
            const response = await axiosInstance.get<ApiSupplierResponse>('/supplier/', {
                params: {
                    page,
                    limit,
                    ...(search && { search }),
                    ...(sortField && { sortField }),
                    ...(sortOrder && { sortOrder }),
                },
            });
            return response.data;
        } catch (error) {
            console.error('Error fetching suppliers:', error);
            throw error;
        }
    };

    /**
     * Get a specific supplier by ID
     */
    getSupplierById = async (supplier_id: string): Promise<SupplierUpdate> => {
        try {
            const response = await axiosInstance.get<SupplierUpdate>(`/supplier/${supplier_id}`);
            return response.data;
        } catch (error) {
            console.error('Error fetching supplier:', error);
            throw error;
        }
    };

    /**
     * Get a specific supplier with payment information by ID
     */
    getSupplierWithPaymentsById = async (supplier_id: string): Promise<SupplierWithPayment> => {
        try {
            const response = await axiosInstance.get<SupplierWithPayment>(`/supplier/with-payments/${supplier_id}`);
            return response.data;
        } catch (error) {
            console.error('Error fetching supplier with payments:', error);
            throw error;
        }
    };

    /**
     * Create a new supplier
     */
    createSupplier = async (supplierData: CreateSupplierDto): Promise<Supplier> => {
        try {
            const response = await axiosInstance.post<Supplier>('/supplier/', supplierData);
            return response.data;
        } catch (error) {
            console.error('Error creating supplier:', error);
            throw error;
        }
    };

    /**
     * Update an existing supplier
     */
    updateSupplier = async (supplierData: UpdateSupplierDto): Promise<Supplier> => {
        try {
            const response = await axiosInstance.patch<Supplier>(
                `/supplier/${supplierData.supplier_id}`, 
                supplierData
            );
            return response.data;
        } catch (error) {
            console.error('Error updating supplier:', error);
            throw error;
        }
    };

    /**
     * Delete a supplier
     */
    deleteSupplier = async (supplier_id: string): Promise<void> => {
        try {
            await axiosInstance.delete(`/supplier/${supplier_id}`);
        } catch (error) {
            console.error('Error deleting supplier:', error);
            throw error;
        }
    };
}