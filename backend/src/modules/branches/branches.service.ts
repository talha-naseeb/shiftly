import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branches.dto';

@Injectable()
export class BranchesService {
  constructor(private prisma: PrismaService) {}

  async findAll(workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    return this.prisma.branch.findMany({
      where: { isActive: true, workspaceId },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const branch = await this.prisma.branch.findFirst({
      where: { id, workspaceId },
      include: {
        users: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            role: true,
            department: true,
          },
        },
      },
    });

    if (!branch) {
      throw new NotFoundException(`Branch with ID ${id} not found.`);
    }

    return branch;
  }

  async findAllForAdmin(workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    return this.prisma.branch.findMany({
      where: { isActive: true, workspaceId },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            users: { where: { isActive: true } },
            attendance: { where: { timestamp: { gte: startOfToday, lte: endOfToday } } },
          },
        },
      },
    });
  }

  async create(createDto: CreateBranchDto, actorUserId?: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const created = await this.prisma.branch.create({
      data: {
        ...createDto,
        workspaceId,
        nameAr: createDto.nameAr || createDto.name,
        cityAr: createDto.cityAr || createDto.city,
        geofenceRadiusMeters: createDto.geofenceRadiusMeters ?? 150,
        radiusMeters: createDto.geofenceRadiusMeters ?? 150,
      },
    });
    if (this.prisma.auditLog?.create) {
      await this.prisma.auditLog.create({
        data: {
          workspaceId,
          actorUserId: actorUserId ?? null,
          action: 'BRANCH_CREATED',
          resource: 'Branch',
          detailsJson: {
            branchId: created.id,
            name: created.name,
            city: created.city,
            geofenceRadiusMeters: created.geofenceRadiusMeters,
          },
        },
      });
    }
    return created;
  }

  async update(id: string, updateDto: UpdateBranchDto, actorUserId?: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    await this.findById(id, workspaceId);
    const updated = await this.prisma.branch.update({
      where: { id },
      data: {
        ...updateDto,
        ...(updateDto.geofenceRadiusMeters !== undefined
          ? { radiusMeters: updateDto.geofenceRadiusMeters }
          : {}),
      },
    });
    if (this.prisma.auditLog?.create) {
      await this.prisma.auditLog.create({
        data: {
          workspaceId,
          actorUserId: actorUserId ?? null,
          action: 'BRANCH_UPDATED',
          resource: 'Branch',
          detailsJson: {
            branchId: updated.id,
            name: updated.name,
            geofenceRadiusMeters: updated.geofenceRadiusMeters,
          },
        },
      });
    }
    return updated;
  }

  async remove(id: string, actorUserId?: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const branch = await this.findById(id, workspaceId);

    if (this.prisma.user?.updateMany) {
      await this.prisma.user.updateMany({
        where: {
          branchId: id,
          memberships: { some: { workspaceId, status: 'ACTIVE' } },
        },
        data: { branchId: null },
      });
    }
    if (this.prisma.attendanceRecord?.updateMany) {
      await this.prisma.attendanceRecord.updateMany({
        where: { branchId: id, workspaceId },
        data: { branchId: null },
      });
    }

    await this.prisma.branch.delete({
      where: { id },
    });

    if (this.prisma.auditLog?.create) {
      await this.prisma.auditLog.create({
        data: {
          workspaceId,
          actorUserId: actorUserId ?? null,
          action: 'BRANCH_DELETED',
          resource: 'Branch',
          detailsJson: {
            branchId: branch.id,
            name: branch.name,
            code: branch.code,
            city: branch.city,
            unassignedEmployeesCount: branch.users?.length ?? 0,
          },
        },
      });
    }

    return {
      deleted: true,
      id: branch.id,
      name: branch.name,
      unassignedEmployeesCount: branch.users?.length ?? 0,
    };
  }
}
